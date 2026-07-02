import type { Conversation, AppSettings } from "../types.ts";

const CONVERSATIONS_KEY = "peyk_conversations";
const SETTINGS_KEY = "peyk_settings";
const API_KEY_KEY = "peyk_api_key";

function safeGetItem<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeSetItem(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error("Failed to save to localStorage:", e);
  }
}

export const storage = {
  // Conversations
  getConversations(): Conversation[] {
    return safeGetItem<Conversation[]>(CONVERSATIONS_KEY, []);
  },

  saveConversations(conversations: Conversation[]): void {
    safeSetItem(CONVERSATIONS_KEY, conversations);
  },

  // Settings (without API key - stored separately)
  getSettings(): AppSettings {
    const defaults: AppSettings = { apiKey: "", model: "openai/gpt-4o" };
    return safeGetItem<AppSettings>(SETTINGS_KEY, defaults);
  },

  saveSettings(settings: AppSettings): void {
    const { apiKey, ...rest } = settings;
    safeSetItem(SETTINGS_KEY, rest);
    if (apiKey) {
      this.setApiKey(apiKey);
    }
  },

  // API Key stored separately for minor security
  getApiKey(): string {
    try {
      return localStorage.getItem(API_KEY_KEY) ?? "";
    } catch {
      return "";
    }
  },

  setApiKey(key: string): void {
    try {
      localStorage.setItem(API_KEY_KEY, key);
    } catch (e) {
      console.error("Failed to save API key:", e);
    }
  },

  clearApiKey(): void {
    try {
      localStorage.removeItem(API_KEY_KEY);
    } catch {
      // ignore
    }
  },

  // Clear all data
  clearAll(): void {
    try {
      localStorage.removeItem(CONVERSATIONS_KEY);
      localStorage.removeItem(SETTINGS_KEY);
      localStorage.removeItem(API_KEY_KEY);
    } catch {
      // ignore
    }
  },
};
