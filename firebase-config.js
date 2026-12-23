self.FIREBASE_CONFIG = {
  apiKey: "AIzaSyAj3Zy_26Lc_-6RHP_Ed0itRG-ZPNRPAPk",
  authDomain: "farm-desk-and-agro-service.firebaseapp.com",
  projectId: "farm-desk-and-agro-service",
  storageBucket: "farm-desk-and-agro-service.firebasestorage.app",
  messagingSenderId: "1080357853995",
  appId: "1:1080357853995:web:37e1b2abedde960ba8c36e",
  measurementId: "G-6FYRS4WGSW"
};

self.FARM_VAPID_KEY = "";

if (typeof window !== "undefined") {
  window.FIREBASE_CONFIG = self.FIREBASE_CONFIG;
  window.FARM_VAPID_KEY = self.FARM_VAPID_KEY;
}
