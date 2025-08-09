import { customProvider } from 'ai';
import { createAzure } from '@ai-sdk/azure';
import {
  artifactModel,
  chatModel,
  reasoningModel,
  titleModel,
} from './models.test';
import { isTestEnvironment } from '../constants';

function toV2Model(model: any) {
  const v2Model = Object.create(Object.getPrototypeOf(model));
  Object.assign(v2Model, model);

  v2Model.specificationVersion = 'v2';
  if (!v2Model.supportedUrls) {
    v2Model.supportedUrls = {};
  }

  return v2Model;
}

// Enhanced logging for provider initialization
console.log('[AI/PROVIDER] Initializing AI provider configuration');
console.log('[AI/PROVIDER] Environment check:', {
  isTestEnvironment,
  hasAzureApiKey: !!process.env.AZURE_API_KEY,
  hasAzureResourceName: !!process.env.AZURE_RESOURCE_NAME,
  hasOpenAiApiKey: !!process.env.OPENAI_API_KEY,
  nodeEnv: process.env.NODE_ENV
});

let openaiClient: any = null;

// Configure Azure OpenAI client with comprehensive error handling
try {
  console.log('[AI/PROVIDER] Creating Azure OpenAI client');
  
  if (!process.env.AZURE_API_KEY) {
    throw new Error('AZURE_API_KEY environment variable is not set');
  }
  
  if (!process.env.AZURE_RESOURCE_NAME) {
    throw new Error('AZURE_RESOURCE_NAME environment variable is not set');
  }
  
  openaiClient = createAzure({
    apiKey: process.env.AZURE_API_KEY,
    resourceName: process.env.AZURE_RESOURCE_NAME,
    // Handle TLS certificate issues in development
    fetch: (url, options) => {
      console.log('[AI/PROVIDER] Making API request to:', url);
      
      // For development environments, we may need to handle self-signed certificates
      if (process.env.NODE_ENV === 'development') {
        // Set NODE_TLS_REJECT_UNAUTHORIZED=0 for development only
        process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
      }
      
      return fetch(url, options).catch((error) => {
        console.error('[AI/PROVIDER] Fetch error:', {
          url,
          error: error.message,
          stack: error.stack
        });
        throw error;
      });
    },
  });
  
  console.log('[AI/PROVIDER] Azure OpenAI client created successfully');
} catch (error) {
  console.error('[AI/PROVIDER] Failed to create Azure OpenAI client:', {
    error: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined
  });
  
  // Don't throw here, let the provider creation handle the fallback
}

// Create provider with comprehensive error handling
let myProvider: any = null;

try {
  console.log('[AI/PROVIDER] Creating provider with models:', {
    isTestEnvironment,
    testModels: isTestEnvironment
      ? ['chat-model', 'chat-model-reasoning', 'title-model', 'artifact-model']
      : null,
    azureModels: !isTestEnvironment
      ? ['gpt-4.1-mini', 'o4-mini', 'gpt-4.1-mini', 'gpt-4.1-mini']
      : null,
  });

  if (isTestEnvironment) {
    console.log('[AI/PROVIDER] Using test environment models');
    myProvider = customProvider({
      languageModels: {
        'chat-model': chatModel,
        'chat-model-reasoning': reasoningModel,
        'title-model': titleModel,
        'artifact-model': artifactModel,
      },
    });
  } else {
    console.log('[AI/PROVIDER] Using Azure OpenAI models');
    
    if (!openaiClient) {
      throw new Error('Azure OpenAI client is not available');
    }
    
    // Test model creation with error handling
    const models: Record<string, any> = {};
    
    try {
      console.log('[AI/PROVIDER] Creating chat-model (gpt-4.1-mini)');
      models['chat-model'] = openaiClient('gpt-4.1-mini');
    } catch (error) {
      console.error('[AI/PROVIDER] Failed to create chat-model:', error);
      throw new Error(`Failed to create chat-model: ${error instanceof Error ? error.message : String(error)}`);
    }
    
    try {
      console.log('[AI/PROVIDER] Creating chat-model-reasoning (o4-mini)');
      models['chat-model-reasoning'] = openaiClient('o4-mini');
    } catch (error) {
      console.error('[AI/PROVIDER] Failed to create chat-model-reasoning:', error);
      throw new Error(`Failed to create chat-model-reasoning: ${error instanceof Error ? error.message : String(error)}`);
    }
    
    try {
      console.log('[AI/PROVIDER] Creating title-model (gpt-4.1-mini)');
      models['title-model'] = openaiClient('gpt-4.1-mini');
    } catch (error) {
      console.error('[AI/PROVIDER] Failed to create title-model:', error);
      throw new Error(`Failed to create title-model: ${error instanceof Error ? error.message : String(error)}`);
    }
    
    try {
      console.log('[AI/PROVIDER] Creating artifact-model (gpt-4.1-mini)');
      models['artifact-model'] = openaiClient('gpt-4.1-mini');
    } catch (error) {
      console.error('[AI/PROVIDER] Failed to create artifact-model:', error);
      throw new Error(`Failed to create artifact-model: ${error instanceof Error ? error.message : String(error)}`);
    }
    
    myProvider = customProvider({
      languageModels: models,
    });
  }
  
  console.log('[AI/PROVIDER] Provider initialized successfully');
} catch (error) {
  console.error('[AI/PROVIDER] Critical error during provider initialization:', {
    error: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
    isTestEnvironment,
    hasOpenaiClient: !!openaiClient
  });
  
  // Fallback to test models if production setup fails
  console.log('[AI/PROVIDER] Falling back to test models due to initialization failure');
  myProvider = customProvider({
    languageModels: {
      'chat-model': chatModel,
      'chat-model-reasoning': reasoningModel,
      'title-model': titleModel,
      'artifact-model': artifactModel,
    },
  });
}

export { myProvider };
