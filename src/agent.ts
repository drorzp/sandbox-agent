import type { AIMessage } from "../types";
import { addMessage,getMessages, saveToolResponse } from "./memory";
import { runLLM } from "./llm";
import { logMessage } from "./ui";
import { runTool } from "./toolRunner";

export const runAgent = async ({userMessage,tools}:{userMessage:string,tools:any[]}) => {

    await addMessage([{ role: 'user', content: userMessage }]);
    while (true) {
        const history = await getMessages();
        const response = await runLLM({ messages: history,tools });
        await addMessage([response]);
        if(response.content){
            logMessage(response);
            return  getMessages();
        }
        if(response.tool_calls){
            const toolCall = response.tool_calls[0];
            logMessage(response)
            const toolResponse = await runTool(toolCall,userMessage);
            await saveToolResponse(toolCall.id, toolResponse);
        }
    }
}