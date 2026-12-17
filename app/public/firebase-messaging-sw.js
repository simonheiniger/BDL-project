// Firebase Cloud Messaging Service Worker fuer iOS Safari PWA (ab iOS 16.4+) & Web-Browser
importScripts("https://www.gstatic.com/firebasejs/11.10.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyAPhgm9r5RgNP1sYTyDhWXuC43SGE2PP7c",
  authDomain: "bdl-pets.firebaseapp.com",
  projectId: "bdl-pets",
  storageBucket: "bdl-pets.firebasestorage.app",
  messagingSenderId: "994389502139",
  appId: "1:994389502139:web:50cc53c617f20d1734219e",
});

const messaging = firebase.messaging();

// Hintergrund-Nachrichten anzeigen (falls FCM sie nicht automatisch rendert)
messaging.onBackgroundMessage((payload) => {
  const title = payload?.notification?.title || "BDL Pets";
  const body = payload?.notification?.body || "Neue Aktivität in BDL Pets!";
  const tag = payload?.data?.tag || payload?.notification?.tag || "bdl-pets";
  self.registration.showNotification(title, {
    body,
    icon: "/apple-touch-icon.png",
    badge: "/apple-touch-icon.png",
    tag,
  });
});

// Klick auf Benachrichtigung oeffnet bzw. fokussiert die App
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow("/");
      return undefined;
    }),
  );
});
