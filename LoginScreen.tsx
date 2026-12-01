// Login-Screen (Remote-Browser im Handy).
//
// Der Login-Browser laeuft auf dem Server (Chrome auf Xvfb :99 mit dem Profil des
// Backends). Diese Ansicht zeigt ihn per noVNC in einer WebView. Damit entstehen
// Cookies serverseitig im Backend-Profil -- die App braucht keinen Zugriff auf den
// iOS-Cookie-Store und kein natives Modul.
//
// Bedienung wie ein natives Fenster: Das Bild ist antippbar (Maus/Touch geht an den
// Remote-Browser), die iOS-Tastatur erscheint NUR wenn dort ein Textfeld den Fokus
// hat (die Seite fragt dafuer GET /api/login/state; der Server liest den Fokus per
// CDP in Chrome). Keine eigene Tastenleiste, kein Textfeld in der App.
// Ist die Anmeldung durch, meldet die Seite "login-done"; dann werden die Cookies
// automatisch gesichert (onFinish) und die Ansicht schliesst sich.
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { Ionicons } from "./icons";
import { colors } from "./theme";
import { allowLoginUrl, loginAllowedOrigin } from "./lib/loginUrl";

type Props = {
  visible: boolean;
  title: string;
  url: string | null;
  busy: boolean;
  status: string | null;
  onFinish: () => void;
  onCancel: () => void;
};

export default function LoginScreen({ visible, title, url, busy, status, onFinish, onCancel }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // Nur den Session-Ordner dieser Login-Sitzung laden: /login-browser/<ticket>/…
  // Details und Begruendung: lib/loginUrl.ts (dort auch getestet).
  const allowUrl = (candidate: string) => allowLoginUrl(url, candidate);
  // originWhitelist statt "*": sonst ist die WebView-Policy selbst offen und die
  // Freigabe haengt allein an onShouldStartLoadWithRequest.
  const webRef = useRef<WebView>(null);
  const allowedOrigin = loginAllowedOrigin(url);

  useEffect(() => {
    if (!visible) {
      setLoaded(false);
      setNote(null);
    }
  }, [visible]);

  // Meldung der Seite: die Anmeldung ist durch -> Cookies sichern, Ansicht zu.
  function onPageMessage(raw: string) {
    let msg: any = null;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || msg.type !== "login-done") return;
    setNote("Anmeldung fertig — Zugangsdaten werden gesichert …");
    onFinish();
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onCancel}>
      <View style={styles.wrap}>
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
                // iOS oeffnet die Tastatur sonst NUR bei direktem Tippen auf ein
                // Formularelement — focus() aus dem noVNC-Code heraus wird
                // ignoriert (Standard in WKWebView ist true).
                keyboardDisplayRequiresUserAction={false}
                onLoadEnd={() => setLoaded(true)}
                // Meldung der Seite: Anmeldung durch -> Cookies sichern, Ansicht zu.
                onMessage={(e) => onPageMessage(e.nativeEvent.data)}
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

        {/* Nur ein kleiner Schliessen-Knopf ueber dem Bild — das Fenster selbst
            ist randlos, damit es wie ein natives Fenster wirkt. */}
        <Pressable
          onPress={onCancel}
          hitSlop={12}
          style={styles.close}
          accessibilityRole="button"
          accessibilityLabel={`${title} schliessen`}
        >
          <Ionicons name="close" size={18} color="#fff" />
        </Pressable>

        {busy || note || status ? (
          <View style={styles.toast} pointerEvents="none">
            {busy ? <ActivityIndicator size="small" color="#fff" /> : null}
            <Text style={styles.toastText} numberOfLines={2}>
              {note || status || "Sichere Zugangsdaten …"}
            </Text>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "#000" },
  screen: { flex: 1, backgroundColor: "#000" },
  web: { flex: 1, backgroundColor: "#000" },
  loading: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
    alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.bg,
  },
  loadingText: { fontSize: 13, color: colors.muted },
  close: {
    position: "absolute", top: 46, left: 12, width: 32, height: 32, borderRadius: 16,
    alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,.42)",
  },
  toast: {
    position: "absolute", bottom: 34, left: 24, right: 24, flexDirection: "row",
    alignItems: "center", justifyContent: "center", gap: 8,
    paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999,
    backgroundColor: "rgba(20,22,26,.86)",
  },
  toastText: { flexShrink: 1, fontSize: 12.5, fontWeight: "600", color: "#fff", textAlign: "center" },
});
