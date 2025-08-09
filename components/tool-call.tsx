import { DocumentToolCall } from './document';

import type { ToolUIPart } from 'ai';
import { cx } from 'class-variance-authority';
import { Weather } from './weather';
import { DocumentPreview } from './document-preview';
import { ToolArcadeAuthorization } from './tool-arcade-authorization';

type ToolCallProps = {
  toolInvocation: ToolUIPart;
  isReadonly: boolean;
  addToolResult: ({
    toolCallId,
    result,
  }: {
    toolCallId: string;
    result: any;
  }) => void;
};

export function ToolCall({
  toolInvocation,
  isReadonly,
  addToolResult,
}: ToolCallProps) {
  const args = 'args' in toolInvocation ? toolInvocation.args : {};
  const toolName = 'toolName' in toolInvocation ? (toolInvocation.toolName as string) : '';

  if (toolName === 'getWeather') {
    return (
      <div className={cx({ skeleton: true })}>
        <Weather />
      </div>
    );
  }

  if (toolName === 'createDocument') {
    return (
      <div>
        <DocumentPreview isReadonly={isReadonly} args={args} />
      </div>
    );
  }

  if (toolName === 'updateDocument') {
    return (
      <div>
        <DocumentToolCall type="update" args={args as any} isReadonly={isReadonly} />
      </div>
    );
  }

  if (toolName === 'requestSuggestions') {
    return (
      <div>
        <DocumentToolCall
          type="request-suggestions"
          args={args as any}
          isReadonly={isReadonly}
        />
      </div>
    );
  }

  return (
    <div>
      <ToolArcadeAuthorization
        toolInvocation={toolInvocation}
        addToolResult={addToolResult}
      />
    </div>
  );
}
