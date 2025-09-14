import { decisionSearchToolDefinition } from "../belgium/decisionLookup";
import { ArticleSearchToolDefinition } from "../belgium/articleLookup";
import { documentSearchToolDefinition } from "../belgium/documentLookup";
import { lightRagSearchToolDefinition } from "../belgium/lightrag";
export const tools = [
  decisionSearchToolDefinition,
  ArticleSearchToolDefinition,
  documentSearchToolDefinition,
  lightRagSearchToolDefinition
]