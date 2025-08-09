import { DocumentPreview } from './document-preview';

import type { ToolUIPart } from 'ai';
import { Weather } from './weather';
import { DocumentToolResult } from './document';
import { ToolResultAccordion } from './tool-result-accordion';
import OneWayFlightMessage from './arcade-tool-calls/flights/search-search-one-way-flights';
import RoundtripFlightMessage from './arcade-tool-calls/flights/search-search-roundtrip-flights';

type ToolResultProps = {
  toolInvocation: Extract<ToolUIPart, { state: 'output-available' }>;
  isReadonly: boolean;
};

export function ToolResult({ toolInvocation, isReadonly }: ToolResultProps) {
  const { output: result } = toolInvocation;
  const toolName = 'toolName' in toolInvocation ? (toolInvocation.toolName as string) : '';

  if (toolName === 'getWeather') {
    return <Weather weatherAtLocation={result as any} />;
  }

  if (toolName === 'createDocument') {
    return <DocumentPreview isReadonly={isReadonly} result={result as any} />;
  }

  if (toolName === 'updateDocument') {
    return (
      <DocumentToolResult
        type="update"
        result={result as any}
        isReadonly={isReadonly}
      />
    );
  }

  if (toolName === 'requestSuggestions') {
    return (
      <DocumentToolResult
        type="request-suggestions"
        result={result as any}
        isReadonly={isReadonly}
      />
    );
  }

  if (toolName === 'Search_SearchOneWayFlights' && (result as any)?.output?.value) {
    return <OneWayFlightMessage data={(result as any).output.value} />;
  }

  if (toolName === 'Search_SearchRoundtripFlights' && (result as any)?.output?.value) {
    return <RoundtripFlightMessage data={(result as any).output.value} />;
  }

  return <ToolResultAccordion toolInvocation={toolInvocation} />;
}
