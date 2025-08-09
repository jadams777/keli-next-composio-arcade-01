import {
  convertToModelMessages,
  createUIMessageStream,
  JsonToSseTransformStream,
  smoothStream,
  stepCountIs,
  streamText,
} from 'ai';
import { auth, type UserType } from '@/app/(auth)/auth';
import { type RequestHints, systemPrompt } from '@/lib/ai/prompts';
import {
  createStreamId,
  deleteChatById,
  getChatById,
  getMessageCountByUserId,
  getMessagesByChatId,
  saveChat,
  saveMessages,
} from '@/lib/db/queries';
import { convertToUIMessages, generateUUID } from '@/lib/utils';
import { generateTitleFromUserMessage } from '../../actions';
import { createDocument } from '@/lib/ai/tools/create-document';
import { updateDocument } from '@/lib/ai/tools/update-document';
import { requestSuggestions } from '@/lib/ai/tools/request-suggestions';
import { getWeather } from '@/lib/ai/tools/get-weather';
import { isProductionEnvironment } from '@/lib/constants';
import { myProvider } from '@/lib/ai/providers';
import { entitlementsByUserType } from '@/lib/ai/entitlements';
import { postRequestBodySchema, type PostRequestBody } from './schema';
import { geolocation } from '@vercel/functions';
import {
  createResumableStreamContext,
  type ResumableStreamContext,
} from 'resumable-stream';
import { after } from 'next/server';
import { ChatSDKError } from '@/lib/errors';
import type { ChatMessage } from '@/lib/types';
import type { ChatModel } from '@/lib/ai/models';
import type { VisibilityType } from '@/components/visibility-selector';

export const maxDuration = 60;

let globalStreamContext: ResumableStreamContext | null = null;

export function getStreamContext() {
  if (!globalStreamContext) {
    try {
      globalStreamContext = createResumableStreamContext({
        waitUntil: after,
      });
    } catch (error: any) {
      if (error.message.includes('REDIS_URL')) {
        console.log(
          ' > Resumable streams are disabled due to missing REDIS_URL',
        );
      } else {
        console.error(error);
      }
    }
  }

  return globalStreamContext;
}

export async function POST(request: Request) {
  console.log('[API/CHAT] POST request received');
  let requestBody: PostRequestBody;

  try {
    console.log('[API/CHAT] Parsing request body');
    const json = await request.json();
    requestBody = postRequestBodySchema.parse(json);
    console.log('[API/CHAT] Request body parsed successfully:', {
      id: requestBody.id,
      messageId: requestBody.message?.id,
      selectedChatModel: requestBody.selectedChatModel,
      selectedVisibilityType: requestBody.selectedVisibilityType
    });
  } catch (error) {
    console.error('[API/CHAT] Failed to parse request body:', error);
    return new ChatSDKError('bad_request:api').toResponse();
  }

  try {
    const {
      id,
      message,
      selectedChatModel,
      selectedVisibilityType,
    }: {
      id: string;
      message: ChatMessage;
      selectedChatModel: ChatModel['id'];
      selectedVisibilityType: VisibilityType;
    } = requestBody;

    console.log('[API/CHAT] Authenticating user');
    const session = await auth();

    if (!session?.user) {
      console.log('[API/CHAT] Authentication failed - no session or user');
      return new ChatSDKError('unauthorized:chat').toResponse();
    }
    
    console.log('[API/CHAT] User authenticated:', {
      userId: session.user.id,
      userType: session.user.type
    });

    const userType: UserType = session.user.type;

    console.log('[API/CHAT] Checking message count for rate limiting');
    const messageCount = await getMessageCountByUserId({
      id: session.user.id,
      differenceInHours: 24,
    });
    
    console.log('[API/CHAT] Message count check:', {
      messageCount,
      maxAllowed: entitlementsByUserType[userType].maxMessagesPerDay,
      userType
    });

    if (messageCount > entitlementsByUserType[userType].maxMessagesPerDay) {
      console.log('[API/CHAT] Rate limit exceeded');
      return new ChatSDKError('rate_limit:chat').toResponse();
    }

    console.log('[API/CHAT] Fetching chat by ID:', id);
    const chat = await getChatById({ id });

    if (!chat) {
      console.log('[API/CHAT] Chat not found, creating new chat');
      const title = await generateTitleFromUserMessage({
        message,
      });
      console.log('[API/CHAT] Generated title:', title);

      await saveChat({
        id,
        userId: session.user.id,
        title,
        visibility: selectedVisibilityType,
      });
      console.log('[API/CHAT] New chat saved successfully');
    } else {
      console.log('[API/CHAT] Existing chat found:', {
        chatId: chat.id,
        chatUserId: chat.userId,
        currentUserId: session.user.id
      });
      
      if (chat.userId !== session.user.id) {
        console.log('[API/CHAT] Access forbidden - user does not own chat');
        return new ChatSDKError('forbidden:chat').toResponse();
      }
    }

    console.log('[API/CHAT] Fetching messages from database');
    const messagesFromDb = await getMessagesByChatId({ id });
    console.log('[API/CHAT] Messages fetched:', {
      messageCount: messagesFromDb.length
    });
    
    const uiMessages = [...convertToUIMessages(messagesFromDb), message];
    console.log('[API/CHAT] UI messages prepared:', {
      totalMessages: uiMessages.length
    });

    const { longitude, latitude, city, country } = geolocation(request);

    const requestHints: RequestHints = {
      longitude,
      latitude,
      city,
      country,
    };

    console.log('[API/CHAT] Saving user message to database');
    await saveMessages({
      messages: [
        {
          chatId: id,
          id: message.id,
          role: 'user',
          parts: message.parts,
          attachments: [],
          createdAt: new Date(),
        },
      ],
    });
    console.log('[API/CHAT] User message saved successfully');

    console.log('[API/CHAT] Creating stream ID');
    const streamId = generateUUID();
    await createStreamId({ streamId, chatId: id });
    console.log('[API/CHAT] Stream ID created:', streamId);

    console.log('[API/CHAT] Creating UI message stream');
    const stream = createUIMessageStream({
      execute: ({ writer: dataStream }) => {
        console.log('[API/CHAT] Executing stream with AI model:', selectedChatModel);
        const result = streamText({
          model: myProvider.languageModel(selectedChatModel),
          system: systemPrompt({ selectedChatModel, requestHints }),
          messages: convertToModelMessages(uiMessages),
          stopWhen: stepCountIs(5),
          experimental_activeTools:
            selectedChatModel === 'chat-model-reasoning'
              ? []
              : [
                  'getWeather',
                  'createDocument',
                  'updateDocument',
                  'requestSuggestions',
                ],
          experimental_transform: smoothStream({ chunking: 'word' }),
          tools: {
            getWeather,
            createDocument: createDocument({ session, dataStream }),
            updateDocument: updateDocument({ session, dataStream }),
            requestSuggestions: requestSuggestions({
              session,
              dataStream,
            }),
          },
          experimental_telemetry: {
            isEnabled: isProductionEnvironment,
            functionId: 'stream-text',
          },
        });

        console.log('[API/CHAT] Starting stream consumption');
        result.consumeStream();

        dataStream.merge(
          result.toUIMessageStream({
            sendReasoning: true,
          }),
        );
        console.log('[API/CHAT] Stream merged successfully');
      },
      generateId: generateUUID,
      onFinish: async ({ messages }) => {
        console.log('[API/CHAT] Stream finished, saving messages:', {
          messageCount: messages.length
        });
        try {
          await saveMessages({
            messages: messages.map((message) => ({
              id: message.id,
              role: message.role,
              parts: message.parts,
              createdAt: new Date(),
              attachments: [],
              chatId: id,
            })),
          });
          console.log('[API/CHAT] Messages saved successfully after stream finish');
        } catch (error) {
          console.error('[API/CHAT] Failed to save messages after stream finish:', error);
        }
      },
      onError: (error) => {
        console.error('[API/CHAT] Stream error occurred:', error);
        return 'Oops, an error occurred!';
      },
    });

    console.log('[API/CHAT] Setting up response stream');
    const streamContext = getStreamContext();

    if (streamContext) {
      console.log('[API/CHAT] Using resumable stream context');
      return new Response(
        await streamContext.resumableStream(streamId, () =>
          stream.pipeThrough(new JsonToSseTransformStream()),
        ),
      );
    } else {
      console.log('[API/CHAT] Using regular stream (no resumable context)');
      return new Response(stream.pipeThrough(new JsonToSseTransformStream()));
    }
  } catch (error) {
    console.error('[API/CHAT] Unhandled error in POST request:', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      name: error instanceof Error ? error.name : undefined
    });
    
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }
    
    // Return a proper 500 response for any unhandled errors
    return new Response(
      JSON.stringify({ 
        error: 'Internal server error',
        message: 'An unexpected error occurred while processing your request'
      }),
      { 
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }
}

export async function DELETE(request: Request) {
  console.log('[API/CHAT] DELETE request received');
  
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    console.log('[API/CHAT] DELETE request for chat ID:', id);

    if (!id) {
      console.log('[API/CHAT] DELETE request missing chat ID');
      return new ChatSDKError('bad_request:api').toResponse();
    }

    console.log('[API/CHAT] Authenticating user for DELETE');
    const session = await auth();

    if (!session?.user) {
      console.log('[API/CHAT] DELETE authentication failed - no session or user');
      return new ChatSDKError('unauthorized:chat').toResponse();
    }
    
    console.log('[API/CHAT] DELETE user authenticated:', {
      userId: session.user.id
    });

    console.log('[API/CHAT] Fetching chat for deletion verification');
    const chat = await getChatById({ id });

    if (!chat) {
      console.log('[API/CHAT] Chat not found for deletion:', id);
      return new ChatSDKError('bad_request:api').toResponse();
    }

    if (chat.userId !== session.user.id) {
      console.log('[API/CHAT] DELETE access forbidden - user does not own chat:', {
        chatUserId: chat.userId,
        currentUserId: session.user.id
      });
      return new ChatSDKError('forbidden:chat').toResponse();
    }

    console.log('[API/CHAT] Deleting chat:', id);
    const deletedChat = await deleteChatById({ id });
    console.log('[API/CHAT] Chat deleted successfully');

    return Response.json(deletedChat, { status: 200 });
  } catch (error) {
    console.error('[API/CHAT] Unhandled error in DELETE request:', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      name: error instanceof Error ? error.name : undefined
    });
    
    if (error instanceof ChatSDKError) {
      return error.toResponse();
    }
    
    // Return a proper 500 response for any unhandled errors
    return new Response(
      JSON.stringify({ 
        error: 'Internal server error',
        message: 'An unexpected error occurred while deleting the chat'
      }),
      { 
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }
}
