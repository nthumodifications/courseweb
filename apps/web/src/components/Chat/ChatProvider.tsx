import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  ReactNode,
} from "react";
import {
  useAIChat,
  ChatMessage,
  ChatError,
  QuotaError,
} from "@/hooks/useAIChat";
import { trackEvent } from "@/lib/analytics";

interface ChatContextValue {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  messages: ChatMessage[];
  isLoading: boolean;
  error: string | null;
  chatError: ChatError | null;
  quotaError: QuotaError | null;
  requiresSignIn: boolean;
  sendMessage: (content: string) => Promise<void>;
  retryLastMessage: () => Promise<void>;
  cancel: () => void;
  clear: () => void;
  clearQuotaError: () => void;
  clearError: () => void;
}

const ChatContext = createContext<ChatContextValue | null>(null);

export function ChatProvider({ children }: { readonly children: ReactNode }) {
  const [openState, setOpenState] = useState(false);
  const setIsOpen = useCallback((open: boolean) => {
    setOpenState((prev) => {
      if (prev !== open) {
        trackEvent("ai_chat_action", {
          action: open ? "open" : "close",
          surface: "fab",
        });
      }
      return open;
    });
  }, []);
  const chat = useAIChat();
  const contextValue = useMemo(
    () => ({ isOpen: openState, setIsOpen, ...chat }),
    [openState, setIsOpen, chat],
  );

  return (
    <ChatContext.Provider value={contextValue}>{children}</ChatContext.Provider>
  );
}

export function useChatContext() {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error("useChatContext must be used within ChatProvider");
  }
  return context;
}
