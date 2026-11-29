// Login-Screen (Remote-Browser im Handy).
//
// Der Login-Browser laeuft auf dem Server (Chrome auf Xvfb :99 mit dem Profil des
// Backends). Diese Ansicht zeigt ihn per noVNC in einer WebView. Damit entstehen
// Cookies serverseitig im Backend-Profil -- die App braucht keinen Zugriff auf den
// iOS-Cookie-Store und kein natives Modul.
//
// Bedienung: Das Bild ist antippbar (Maus/Touch wird gesendet), Texteingabe laeuft
// ueber das Feld unten -> POST /api/login/type -> xdotool type im Login-Display.
// Grund: die iOS-Bildschirmtastatur im Canvas liefert keine Sondertasten/Dead-Keys;
// Passwort und OTP sollen nicht getippt werden muessen.
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { WebView } from "react-native-webview";
import { Ionicons } from "./icons";
import { colors } from "./theme";
import * as Clipboard from "expo-clipboard";
import { allowLoginUrl, loginAllowedOrigin } from "./lib/loginUrl";

type Props = {
  visible: boolean;
  title: string;
  url: string | null;
  busy: boolean;
  status: string | null;
  onType: (text: string) => void;
  onKey: (key: string) => void;
  onFinish: () => void;
  onCancel: () => void;
};

const QUICK_KEYS: { key: string; label: string }[] = [
  { key: "Return", label: "Enter" },
  { key: "Tab", label: "Tab" },
  { key: "BackSpace", label: "←" },
  { key: "ctrl+a", label: "Alles" },
  { key: "Escape", label: "Esc" },
];

export default function LoginScreen({ visible, title, url, busy, status, onType, onKey, onFinish, onCancel }: Props) {
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [secret, setSecret] = useState(true);

  // Nur den Session-Ordner dieser Login-Sitzung laden: /login-browser/<ticket>/…
  // Details und Begruendung: lib/loginUrl.ts (dort auch getestet).
  const allowUrl = (candidate: string) => allowLoginUrl(url, candidate);
  // originWhitelist statt "*": sonst ist die WebView-Policy selbst offen und die
  // Freigabe haengt allein an onShouldStartLoadWithRequest.
  const webRef = useRef<WebView>(null);
  const allowedOrigin = loginAllowedOrigin(url);

  useEffect(() => {
    if (!visible) {
      setText("");
      setLoaded(false);
    }
  }, [visible]);

  function sendText() {
    const t = text;
    if (!t.trim()) return;
    onType(t);
    setText("");
  }

  async function pasteFromClipboard() {
    try {
      const clip = await Clipboard.getStringAsync();
      if (clip && clip.trim()) onType(clip.trim());
    } catch {
      /* Zwischenablage nicht lesbar: nichts tun */
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onCancel}>
      <View style={styles.wrap}>
        <View style={styles.header}>
          <Pressable onPress={onCancel} hitSlop={10} accessibilityRole="button" accessibilityLabel="Abbrechen">
            <Ionicons name="close" size={22} color={colors.text} />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Pressable onPress={onFinish} disabled={busy} hitSlop={10} accessibilityRole="button" accessibilityLabel="Fertig, Cookies sichern">
            {busy ? <ActivityIndicator size="small" color={colors.accent} /> : <Text style={styles.done}>Fertig</Text>}
          </Pressable>
        </View>

        <View style={styles.screen}>
          {url && allowUrl(url) && allowedOrigin ? (
            <>
              <WebView
                ref={webRef}
                source={{ uri: url }}
                style={styles.web}
                originWhitelist={allowedOrigin ? [allowedOrigin] : []}
                javaScriptEnabled
                domStorageEnabled
                allowsInlineMediaPlayback
                mediaPlaybackRequiresUserAction={false}
                setSupportMultipleWindows={false}
                onLoadEnd={() => setLoaded(true)}
                // Nur eigene Verbindung zulassen: noVNC laedt ausschliesslich
                // Assets und den WebSocket dieser Session.
                onShouldStartLoadWithRequest={(r) => allowUrl(r.url)}
                // Android-Fallback: der WebViewClient laedt nach 250 ms ohne
                // JS-Antwort ungeprueft weiter. Deshalb hier zusaetzlich hart
                // stoppen, wenn die Ziel-URL ausserhalb der Sitzung liegt.
                onNavigationStateChange={(nav) => {
                  if (nav?.url && !allowUrl(nav.url)) webRef.current?.stopLoading();
                }}
              />
              {!loaded ? (
                <View style={styles.loading}>
                  <ActivityIndicator color={colors.accent} />
                  <Text style={styles.loadingText}>Login-Browser wird verbunden …</Text>
                </View>
              ) : null}
            </>
          ) : (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.loadingText}>Login-Browser wird gestartet …</Text>
            </View>
          )}
        </View>

        <View style={styles.keypad}>
          <View style={styles.keyRow}>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder="Text ins Remote-Fenster tippen (Passwort, OTP)"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={secret}
              returnKeyType="send"
              onSubmitEditing={sendText}
              accessibilityLabel="Text fuer das Remote-Fenster"
            />
            <Pressable
              onPress={() => setSecret((v) => !v)}
              style={styles.chip}
              accessibilityRole="button"
              accessibilityLabel={secret ? "Eingabe sichtbar machen" : "Eingabe verbergen"}
            >
              <Ionicons name={secret ? "eye-off-outline" : "eye-outline"} size={16} color={colors.text} />
            </Pressable>
            <Pressable onPress={sendText} style={styles.sendBtn} accessibilityRole="button" accessibilityLabel="Text senden">
              <Ionicons name="arrow-up" size={18} color={colors.surface} />
            </Pressable>
          </View>
          <View style={styles.keyRow}>
            <Pressable onPress={pasteFromClipboard} style={styles.chip} accessibilityRole="button">
              <Text style={styles.chipText}>Einfügen</Text>
            </Pressable>
            {QUICK_KEYS.map((k) => (
              <Pressable key={k.key} onPress={() => onKey(k.key)} style={styles.chip} accessibilityRole="button">
                <Text style={styles.chipText}>{k.label}</Text>
              </Pressable>
            ))}
          </View>
          {status ? (
            <Text style={styles.status} numberOfLines={3}>
              {status}
            </Text>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  title: { flex: 1, fontSize: 15, fontWeight: "700", color: colors.text },
  done: { fontSize: 15, fontWeight: "700", color: colors.accent },
  screen: { flex: 1, backgroundColor: "#000" },
  web: { flex: 1, backgroundColor: "#000" },
  loading: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.bg },
  loadingText: { fontSize: 13, color: colors.muted },
  keypad: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  keyRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  input: {
    flex: 1,
    minHeight: 36,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.surface2,
    color: colors.text,
    fontSize: 14,
  },
  sendBtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.surface2 },
  chipText: { fontSize: 12, fontWeight: "600", color: colors.text },
  status: { fontSize: 12, color: colors.muted, lineHeight: 16 },
});
