// The Sullivan Nest settings.
// While firebase is null the app runs in DEMO MODE: data stays in this browser only.
// To share between Ady and Adam, paste your Firebase web config here (see SETUP.md).
window.CASA = {
  appName: "The Sullivan Nest",
  firebase: {
    apiKey: "AIzaSyBzPYCQxcuVyaJ5Ow2z4wV8roHX7N8V_cM",
    authDomain: "sullivan-nest.firebaseapp.com",
    projectId: "sullivan-nest",
    storageBucket: "sullivan-nest.firebasestorage.app",
    messagingSenderId: "30247564690",
    appId: "1:30247564690:web:6a8f7788e114617aba3d4b"
  },
  household: "sullivan",
  // Only these Google accounts can open the gate (enforced in firestore.rules).
  // Emails are stored as SHA-256 hashes so they are not readable on the public site.
  people: [
    { name: "Ady",  emailHash: "2e5bc9facb82ac1533689578a2ef61db0067c50e5dd418ce3c426131c605d0c5", color: "#e0567a", ntfyTopic: "sullivan-nest-ady-43d8a0af8609" },
    { name: "Adam", emailHash: "0cb17117a799c1e4b5a7c2c5d926402b009967b6c60fa491172289ac61c0ddae", color: "#3a86c8", ntfyTopic: "sullivan-nest-adam-a1f808ac485a" }
  ],
  // Push notifications via the free ntfy app (ntfy.sh). Each person subscribes to their OWN
  // ntfyTopic above; when one of you adds something, the other one's topic gets a message.
  ntfyServer: "https://ntfy.sh",
  appUrl: "https://adyjoana.github.io/sullivan-nest/",
  calendarId: "faa550913006088e85fcb6b89fe6e0c0abe0a2b248882b14be65152aecedb688@group.calendar.google.com",
  timezone: "Australia/Sydney",
  currency: "AUD",
  tags: [
    { id: "groceries", label: "Groceries", color: "#5c8a74" },
    { id: "petrol",    label: "Petrol",    color: "#6e4fa3" },
    { id: "extras",    label: "Extras",    color: "#c9800a" },
    { id: "other",     label: "Other",     color: "#8a8296" }
  ]
};
