import { buildAssistant } from '../src/chat/assistant.js';

const graph = buildAssistant({});
console.log((await graph.getGraphAsync()).drawMermaid());
