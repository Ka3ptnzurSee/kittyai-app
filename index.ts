import { registerRootComponent } from 'expo';

import App from './App';
import { installGlobalErrorHandlers } from './crashHandler';
import { installTokenGate } from './tokenGate';

// So früh wie möglich: unbehandelte JS-Fehler melden, BEVOR React rendert.
installGlobalErrorHandlers();
// Und die API-Anfragen anhalten, bis der Keychain-Token gelesen ist (sonst 401-Welle
// beim Start und Kopplungs-Schirm bei jedem Öffnen — Befund 01.12.2026).
installTokenGate();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
