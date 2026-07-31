import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, FlatList, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { colors, spacing, typography, touchTarget } from '../../theme';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface AgentChatProps {
  title: string;
  warm?: boolean;
  askFn: (message: string) => Promise<string>;
  placeholder: string;
}

// Shared chat UI for both Nurse Agent and Family Agent - only the persona,
// tool scope, and tone differ server-side (see server/src/routes/agents.ts).
export default function AgentChat({ title, warm, askFn, placeholder }: AgentChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setBusy(true);
    try {
      const reply = await askFn(text);
      setMessages((prev) => [...prev, { role: 'assistant', content: reply }]);
    } catch (err: any) {
      setMessages((prev) => [...prev, { role: 'assistant', content: `Sorry, something went wrong: ${err.message}` }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={80}
    >
      <Text style={[typography.subtitle, { paddingHorizontal: spacing.md, paddingTop: spacing.md }]}>{title}</Text>
      <FlatList<ChatMessage>
        style={styles.list}
        contentContainerStyle={{ padding: spacing.md }}
        data={messages}
        keyExtractor={(_, i) => String(i)}
        renderItem={({ item }) => (
          <View
            style={[
              styles.bubble,
              item.role === 'user' ? styles.userBubble : warm ? styles.warmBubble : styles.assistantBubble,
            ]}
          >
            <Text style={item.role === 'user' ? styles.userText : typography.body}>{item.content}</Text>
          </View>
        )}
        ListEmptyComponent={
          <Text style={typography.caption}>{placeholder}</Text>
        }
      />
      {busy && <ActivityIndicator style={{ marginBottom: spacing.sm }} color={colors.primary} />}
      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder="Ask a question…"
          onSubmitEditing={send}
        />
        <Pressable style={styles.sendButton} onPress={send}>
          <Text style={styles.sendButtonText}>Send</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { flex: 1 },
  bubble: { borderRadius: 14, padding: spacing.md, marginBottom: spacing.sm, maxWidth: '85%' },
  userBubble: { backgroundColor: colors.primary, alignSelf: 'flex-end' },
  assistantBubble: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignSelf: 'flex-start' },
  warmBubble: { backgroundColor: '#EFE9F9', borderWidth: 1, borderColor: colors.familyAccent, alignSelf: 'flex-start' },
  userText: { color: colors.primaryText, fontSize: 16 },
  inputRow: { flexDirection: 'row', padding: spacing.md, gap: spacing.sm },
  input: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
    paddingHorizontal: spacing.md,
    ...touchTarget,
  },
  sendButton: {
    backgroundColor: colors.primary,
    borderRadius: 24,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    ...touchTarget,
  },
  sendButtonText: { color: colors.primaryText, fontWeight: '600' },
});
