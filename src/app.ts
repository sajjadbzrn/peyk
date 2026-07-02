import type { Message, Conversation, AppSettings, ModelOption } from "./types.ts";
import { storage } from "./services/storage.ts";
import { fetchModels, streamChat } from "./services/openrouter.ts";
import { generateId, renderMarkdown, getDefaultTitle, formatDate } from "./utils.ts";

// ─── State ───────────────────────────────────────────────────────
interface State {
  conversations: Conversation[];
  currentId: string | null;
  settings: AppSettings;
  models: ModelOption[];
  isStreaming: boolean;
  isLoadingModels: boolean;
  sidebarOpen: boolean;
  error: string | null;
}

const state: State = {
  conversations: [],
  currentId: null,
  settings: { apiKey: "", model: "openai/gpt-4o" },
  models: [],
  isStreaming: false,
  isLoadingModels: false,
  sidebarOpen: true,
  error: null,
};

let abortController: AbortController | null = null;

function el(sel: string): HTMLElement {
  const elem = document.querySelector<HTMLElement>(sel);
  if (!elem) throw new Error(`Element not found: ${sel}`);
  return elem;
}

// ─── Helpers ─────────────────────────────────────────────────────
function currentConversation(): Conversation | undefined {
  if (!state.currentId) return undefined;
  return state.conversations.find((c) => c.id === state.currentId);
}

function persistConversations(): void {
  storage.saveConversations(state.conversations);
}

// ─── Render Functions ────────────────────────────────────────────
function renderSidebar(): void {
  const list = el("#conversation-list");
  const empty = el("#sidebar-empty");

  if (state.conversations.length === 0) {
    list.innerHTML = "";
    empty.classList.remove("hidden");
    return;
  }

  empty.classList.add("hidden");
  list.innerHTML = state.conversations
    .map(
      (conv) => `
      <div class="conversation-item${conv.id === state.currentId ? " active" : ""}" data-id="${conv.id}">
        <button class="conv-content" data-id="${conv.id}">
          <div class="conv-title">${escapeHtml(conv.title)}</div>
          <div class="conv-meta">
            <span>${formatDate(conv.updatedAt)}</span>
            <span class="conv-model">${escapeHtml(conv.model.split("/").pop() ?? conv.model)}</span>
          </div>
        </button>
        <button class="conversation-delete" data-id="${conv.id}" title="Delete conversation">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    `,
    )
    .join("");
}

function escapeHtml(text: string): string {
  const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };
  return text.replace(/[&<>"']/g, (char) => map[char] ?? char);
}

function renderMessages(): void {
  const container = el("#messages-container");
  const conv = currentConversation();

  if (!conv || conv.messages.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
          </svg>
        </div>
        <h2>Start a conversation</h2>
        <p>Type a message below to begin chatting with AI.</p>
        <div class="quick-actions">
          <button class="quick-action-btn" data-prompt="Write a poem about coding">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            Write a poem
          </button>
          <button class="quick-action-btn" data-prompt="Explain how AI works in simple terms">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            Explain AI
          </button>
          <button class="quick-action-btn" data-prompt="Help me debug my code">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
            Debug code
          </button>
        </div>
      </div>
    `;
    return;
  }

  container.innerHTML = conv.messages
    .map(
      (msg, i) => `
      <div class="message message-${msg.role}${i === conv.messages.length - 1 ? " message-last" : ""}" data-id="${msg.id}">
        <div class="message-row">
          ${msg.role === "assistant" ? `
            <div class="message-avatar">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 2a10 10 0 0 1 10 10c0 5-4 9-10 10-6-1-10-5-10-10A10 10 0 0 1 12 2z"/>
                <path d="M8 12h8"/><path d="M12 8v8"/>
              </svg>
            </div>
          ` : ""}
          <div class="message-bubble">
            <div class="message-content">${msg.role === "assistant" ? renderMarkdown(msg.content) : escapeHtml(msg.content)}</div>
            <div class="message-time">${formatDate(msg.createdAt)}</div>
          </div>
        </div>
      </div>
    `,
    )
    .join("");

  // Scroll to bottom
  requestAnimationFrame(() => {
    container.scrollTop = container.scrollHeight;
  });
}

function renderModelBadge(): void {
  const badge = el("#model-badge");
  const conv = currentConversation();
  const modelId = conv?.model ?? state.settings.model;
  const modelName = modelId.split("/").pop() ?? modelId;
  badge.textContent = modelName;
}

function renderInputState(): void {
  const sendBtn = el("#send-btn");
  const stopBtn = el("#stop-btn");
  const input = el("#message-input") as HTMLTextAreaElement;

  if (state.isStreaming) {
    sendBtn.classList.add("hidden");
    stopBtn.classList.remove("hidden");
    input.disabled = true;
  } else {
    sendBtn.classList.remove("hidden");
    stopBtn.classList.add("hidden");
    input.disabled = false;
    input.focus();
  }
}

function renderApp(): void {
  renderSidebar();
  renderMessages();
  renderModelBadge();
  renderInputState();
  renderSettingsModal();
  renderSidebarToggle();
}

// ─── Settings Modal ──────────────────────────────────────────────
function renderSettingsModal(): void {
  const modal = el("#settings-modal");
  const show = modal.classList.contains("show");

  if (!show) return;

  const apiInput = el("#api-key-input") as HTMLInputElement;
  const modelSelect = el("#model-select") as HTMLSelectElement;
  const statusEl = el("#model-status");

  apiInput.value = state.settings.apiKey || "";

  if (state.isLoadingModels) {
    statusEl.textContent = "Loading models...";
    modelSelect.innerHTML = '<option value="">Loading...</option>';
    modelSelect.disabled = true;
  } else if (state.models.length > 0) {
    statusEl.textContent = `${state.models.length} models available`;
    modelSelect.disabled = false;

    const currentModel = state.settings.model;
    // Group by provider
    const grouped = new Map<string, ModelOption[]>();
    for (const m of state.models) {
      const group = grouped.get(m.provider) ?? [];
      group.push(m);
      grouped.set(m.provider, group);
    }

    let html = "";
    for (const [provider, models] of grouped) {
      html += `<optgroup label="${escapeHtml(provider)}">`;
      for (const m of models) {
        const selected = m.id === currentModel ? " selected" : "";
        html += `<option value="${escapeHtml(m.id)}"${selected}>${escapeHtml(m.name)}</option>`;
      }
      html += "</optgroup>";
    }
    modelSelect.innerHTML = html;
  }
}

function showSettings(): void {
  const modal = el("#settings-modal");
  const overlay = el("#settings-overlay");
  modal.classList.add("show");
  overlay.classList.remove("hidden");

  // Load models if API key is set
  if (state.settings.apiKey && state.models.length === 0) {
    loadModels();
  }

  renderSettingsModal();
}

function hideSettings(): void {
  const modal = el("#settings-modal");
  const overlay = el("#settings-overlay");
  modal.classList.remove("show");
  overlay.classList.add("hidden");
}

async function loadModels(): Promise<void> {
  const apiKey = state.settings.apiKey;
  if (!apiKey) return;

  state.isLoadingModels = true;
  renderSettingsModal();

  try {
    state.models = await fetchModels(apiKey);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load models";
    const statusEl = el("#model-status");
    statusEl.textContent = `Error: ${message}`;
    state.models = [];
  } finally {
    state.isLoadingModels = false;
    renderSettingsModal();
  }
}

// ─── Actions ─────────────────────────────────────────────────────
function newConversation(): void {
  if (state.isStreaming) return;

  state.currentId = null;
  const container = el("#messages-container");
  container.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        </svg>
      </div>
      <h2>Start a conversation</h2>
      <p>Type a message below to begin chatting with AI.</p>
      <div class="quick-actions">
        <button class="quick-action-btn" data-prompt="Write a poem about coding">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
          Write a poem
        </button>
        <button class="quick-action-btn" data-prompt="Explain how AI works in simple terms">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          Explain AI
        </button>
        <button class="quick-action-btn" data-prompt="Help me debug my code">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
          Debug code
        </button>
      </div>
    </div>
  `;
  renderSidebar();
  renderModelBadge();
  el("#chat-header-title").textContent = "New Chat";

  // Focus input
  const input = el("#message-input") as HTMLTextAreaElement;
  input.value = "";
  input.focus();

  // Close sidebar on mobile
  if (window.innerWidth < 768) {
    toggleSidebar();
  }
}

function selectConversation(id: string): void {
  if (state.isStreaming) return;
  state.currentId = id;
  const conv = currentConversation();
  if (conv) {
    el("#chat-header-title").textContent = conv.title;
  }
  renderApp();

  // Close sidebar on mobile
  if (window.innerWidth < 768) {
    toggleSidebar();
  }
}

function toggleSidebar(): void {
  state.sidebarOpen = !state.sidebarOpen;
  renderSidebarToggle();
}

function renderSidebarToggle(): void {
  const sidebar = el("#sidebar");
  const overlay = el("#sidebar-overlay");
  if (state.sidebarOpen) {
    sidebar.classList.remove("-translate-x-full", "sidebar-collapsed");
    sidebar.classList.add("translate-x-0");
    if (window.innerWidth < 768) {
      overlay.classList.remove("hidden");
    }
  } else {
    sidebar.classList.add("-translate-x-full", "sidebar-collapsed");
    sidebar.classList.remove("translate-x-0");
    overlay.classList.add("hidden");
  }
}

async function sendMessage(content: string): Promise<void> {
  const trimmed = content.trim();
  if (!trimmed) return;

  // Check API key
  if (!state.settings.apiKey) {
    showSettings();
    setError("Please set your OpenRouter API key in Settings first.");
    return;
  }

  if (state.isStreaming) return;

  let conv = currentConversation();

  // Create new conversation if none selected
  if (!conv) {
    conv = {
      id: generateId(),
      title: "New Chat",
      messages: [],
      model: state.settings.model,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    state.conversations.unshift(conv);
    state.currentId = conv.id;
    persistConversations();
  }

  // Add user message
  const userMsg: Message = {
    id: generateId(),
    role: "user",
    content: trimmed,
    createdAt: Date.now(),
  };
  conv.messages.push(userMsg);
  conv.updatedAt = Date.now();
  persistConversations();

  // Clear input and show streaming state
  const input = el("#message-input") as HTMLTextAreaElement;
  input.value = "";
  input.style.height = "auto";

  state.isStreaming = true;
  renderApp();

  // Create a placeholder assistant message with cursor
  const assistantMsg: Message = {
    id: generateId(),
    role: "assistant",
    content: "",
    createdAt: Date.now(),
  };
  conv.messages.push(assistantMsg);
  renderMessages();
  
  const container = el("#messages-container");
  
  // Replace the empty assistant message with a typing indicator
  const lastMsgEl = container.querySelector(".message-last");
  if (lastMsgEl) {
    lastMsgEl.innerHTML = `
      <div class="typing-indicator">
        <div class="message-avatar">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2a10 10 0 0 1 10 10c0 5-4 9-10 10-6-1-10-5-10-10A10 10 0 0 1 12 2z"/>
            <path d="M8 12h8"/><path d="M12 8v8"/>
          </svg>
        </div>
        <div class="typing-bubble">
          <div class="typing-dots">
            <div class="typing-dot"></div>
            <div class="typing-dot"></div>
            <div class="typing-dot"></div>
          </div>
          <div class="typing-status">AI is thinking...</div>
        </div>
      </div>
    `;
  }

  // Scroll to bottom
  requestAnimationFrame(() => {
    container.scrollTop = container.scrollHeight;
  });

  // Start streaming
  abortController = new AbortController();

  try {
    const generator = streamChat(
      state.settings.apiKey,
      conv.model,
      conv.messages.slice(0, -1), // exclude the placeholder
      abortController.signal,
    );

    let isFirstChunk = true;

    for await (const chunk of generator) {
      if (chunk.error) {
        // Remove the empty assistant message
        conv.messages.pop();
        setError(chunk.error);
        break;
      }

      if (chunk.content) {
        // On first chunk, replace the typing indicator with the actual message
        if (isFirstChunk) {
          isFirstChunk = false;
          assistantMsg.content = chunk.content;
          const typingEl = container.querySelector(".typing-indicator");
          if (typingEl) {
            typingEl.outerHTML = `
              <div class="message message-assistant message-last" data-id="${assistantMsg.id}">
                <div class="message-row">
                  <div class="message-avatar">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M12 2a10 10 0 0 1 10 10c0 5-4 9-10 10-6-1-10-5-10-10A10 10 0 0 1 12 2z"/>
                      <path d="M8 12h8"/><path d="M12 8v8"/>
                    </svg>
                  </div>
                  <div class="message-bubble">
                    <div class="message-content">${renderMarkdown(assistantMsg.content)}</div>
                    <div class="message-time">${formatDate(assistantMsg.createdAt)}</div>
                  </div>
                </div>
              </div>
            `;
          }
        } else {
          assistantMsg.content += chunk.content;
          // Update the last message content in DOM directly for smooth streaming
          const msgContentEl = container.querySelector(".message-last .message-content");
          if (msgContentEl) {
            msgContentEl.innerHTML = renderMarkdown(assistantMsg.content);
          }
        }
        // Auto-scroll only if user is near the bottom
        const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 100;
        if (isNearBottom) {
          container.scrollTop = container.scrollHeight;
        }
      }

      if (chunk.done) {
        break;
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      conv.messages.pop(); // Remove the empty message if aborted
    } else {
      conv.messages.pop();
      setError(err instanceof Error ? err.message : "An unexpected error occurred.");
    }
  } finally {
    state.isStreaming = false;
    abortController = null;

    // If the assistant message has content, keep it; otherwise remove it
    if (assistantMsg.content.length > 0) {
      // Update the title based on first message
      if (conv.messages.length === 2) {
        conv.title = getDefaultTitle(conv.messages);
        el("#chat-header-title").textContent = conv.title;
      }
      conv.updatedAt = Date.now();
      persistConversations();
    } else {
      // Remove empty assistant message
      const idx = conv.messages.indexOf(assistantMsg);
      if (idx !== -1) {
        conv.messages.splice(idx, 1);
      }
    }

    renderApp();
    input.focus();
  }
}

function stopStreaming(): void {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }
}

function deleteConversation(id: string): void {
  if (state.isStreaming) return;
  state.conversations = state.conversations.filter((c) => c.id !== id);
  if (state.currentId === id) {
    state.currentId = null;
  }
  persistConversations();
  renderApp();
}

let errorTimeout: ReturnType<typeof setTimeout> | null = null;

function setError(message: string): void {
  state.error = message;
  renderError();
  
  if (errorTimeout) clearTimeout(errorTimeout);
  errorTimeout = setTimeout(() => {
    state.error = null;
    renderError();
    errorTimeout = null;
  }, 5000);
}

function renderError(): void {
  const toast = el("#error-toast");
  const message = el("#error-message");
  if (state.error) {
    message.textContent = state.error;
    toast.classList.remove("hidden", "opacity-0");
    toast.classList.add("opacity-100");
  } else {
    toast.classList.add("opacity-0");
    setTimeout(() => toast.classList.add("hidden"), 300);
  }
}

function saveSettings(apiKey: string, model: string): void {
  state.settings.apiKey = apiKey;
  state.settings.model = model;
  storage.saveSettings(state.settings);
  hideSettings();

  // If no conversation is active, update the default model for new conversations
  // If there's an active conversation, keep its model
  renderModelBadge();
}

// ─── Event Handlers ──────────────────────────────────────────────
function setupEventListeners(): void {
  // New chat
  el("#new-chat-btn").addEventListener("click", newConversation);

  // Send message (button click)
  el("#send-btn").addEventListener("click", () => {
    const input = el("#message-input") as HTMLTextAreaElement;
    sendMessage(input.value);
  });

  // Stop streaming
  el("#stop-btn").addEventListener("click", stopStreaming);

  // Send on Enter (Shift+Enter for new line)
  const msgInput = el("#message-input") as HTMLTextAreaElement;
  msgInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(msgInput.value);
    }
  });

  // Auto-resize textarea
  msgInput.addEventListener("input", () => {
    msgInput.style.height = "auto";
    msgInput.style.height = Math.min(msgInput.scrollHeight, 200) + "px";
  });

  // Conversation list delegation
  el("#conversation-list").addEventListener("click", (e) => {
    const deleteBtn = (e.target as HTMLElement).closest(".conversation-delete") as HTMLElement | null;
    if (deleteBtn) {
      const id = deleteBtn.dataset.id;
      if (id) deleteConversation(id);
      return;
    }
    const convBtn = (e.target as HTMLElement).closest(".conv-content") as HTMLElement | null;
    if (convBtn) {
      const id = convBtn.dataset.id;
      if (id) selectConversation(id);
    }
  });

  // Quick action buttons (delegated)
  el("#messages-container").addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest(".quick-action-btn") as HTMLElement | null;
    if (btn) {
      const prompt = btn.dataset.prompt;
      if (prompt) sendMessage(prompt);
    }
  });

  // Settings
  el("#settings-btn").addEventListener("click", showSettings);
  el("#settings-overlay").addEventListener("click", hideSettings);
  el("#settings-close").addEventListener("click", hideSettings);

  // Save settings
  el("#save-settings").addEventListener("click", () => {
    const apiInput = el("#api-key-input") as HTMLInputElement;
    const modelSelect = el("#model-select") as HTMLSelectElement;
    saveSettings(apiInput.value.trim(), modelSelect.value);
  });

  // Test API key / Refresh models
  el("#test-api-btn").addEventListener("click", loadModels);

  // Sidebar toggle
  el("#sidebar-toggle").addEventListener("click", toggleSidebar);
  el("#sidebar-overlay").addEventListener("click", toggleSidebar);

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    // Ctrl/Cmd + K to focus input
    if ((e.metaKey || e.ctrlKey) && e.key === "k") {
      e.preventDefault();
      const input = el("#message-input") as HTMLTextAreaElement;
      input.focus();
    }
    // Escape to close settings
    if (e.key === "Escape") {
      if (el("#settings-modal").classList.contains("show")) {
        hideSettings();
      }
    }
  });

  // Delete conversation (right-click context)
  el("#conversation-list").addEventListener("contextmenu", (e) => {
    const btn = (e.target as HTMLElement).closest(".conversation-item") as HTMLElement | null;
    if (btn) {
      e.preventDefault();
      const id = btn.dataset.id;
      if (id && confirm("Delete this conversation?")) {
        deleteConversation(id);
      }
    }
  });
}

// ─── Init ────────────────────────────────────────────────────────
function renderChatHeader(): void {
  const conv = currentConversation();
  el("#chat-header-title").textContent = conv?.title ?? "New Chat";
}

export function init(): void {
  // Load settings
  const savedSettings = storage.getSettings();
  const apiKey = storage.getApiKey();
  state.settings = { ...savedSettings, apiKey };

  // Load conversations
  state.conversations = storage.getConversations();

  // Set last active conversation
  if (state.conversations.length > 0) {
    state.currentId = state.conversations[0].id;
  }

  renderApp();
  renderChatHeader();
  setupEventListeners();

  // Focus input on load
  setTimeout(() => {
    const input = el("#message-input") as HTMLTextAreaElement;
    input.focus();
  }, 100);
}
