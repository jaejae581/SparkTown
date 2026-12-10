// SparkTown Firebase 웹 앱 설정 (sparklab-1c50c 프로젝트)
export const firebaseConfig = {
  apiKey: "AIzaSyCmEDQWFetGHZUXuqUr-RZO7f-cq-Fdrr8",
  authDomain: "sparklab-1c50c.firebaseapp.com",
  projectId: "sparklab-1c50c",
  storageBucket: "sparklab-1c50c.firebasestorage.app",
  messagingSenderId: "182634149554",
  appId: "1:182634149554:web:6b82550c2474fb61d07bab"
};

export function isFirebaseConfigured() {
  return (
    firebaseConfig.apiKey &&
    firebaseConfig.apiKey !== "YOUR_API_KEY" &&
    firebaseConfig.projectId &&
    firebaseConfig.projectId !== "YOUR_PROJECT_ID"
  );
}
