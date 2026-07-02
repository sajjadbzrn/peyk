export interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  model: string;
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  apiKey: string;
  model: string;
}

export interface ModelOption {
  id: string;
  name: string;
  provider: string;
  description?: string;
  pricing?: {
    prompt: number;
    completion: number;
  };
  context_length?: number;
}

export interface StreamChunk {
  content: string;
  done: boolean;
  error?: string | null;
}

export interface AppError {
  code: string;
  message: string;
  status?: number;
}
