import React from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { ClerkLoaded, ClerkProvider, SignedIn, SignedOut } from "@clerk/clerk-expo";
import { tokenCache } from "@clerk/clerk-expo/token-cache";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { CLERK_PUBLISHABLE_KEY, HAS_VALID_CLERK_KEY } from "./src/config";
import AuthScreen from "./src/screens/AuthScreen";
import ChatScreen from "./src/screens/ChatScreen";

function MissingConfigScreen() {
  return (
    <SafeAreaView style={styles.configContainer}>
      <View style={styles.configCard}>
        <Text style={styles.configTitle}>Setup Required</Text>
        <Text style={styles.configBody}>
          Copy <Text style={styles.mono}>mobile/.env.example</Text> to{" "}
          <Text style={styles.mono}>mobile/.env</Text> and set{" "}
          <Text style={styles.mono}>EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY</Text> and{" "}
          <Text style={styles.mono}>EXPO_PUBLIC_API_URL</Text>, then restart Expo.
        </Text>
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  if (!HAS_VALID_CLERK_KEY) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <MissingConfigScreen />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY} tokenCache={tokenCache}>
        <StatusBar style="light" />
        <ClerkLoaded>
          <SignedIn>
            <ChatScreen />
          </SignedIn>
          <SignedOut>
            <AuthScreen />
          </SignedOut>
        </ClerkLoaded>
      </ClerkProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  configContainer: {
    flex: 1,
    backgroundColor: "#F4F7F5",
    justifyContent: "center",
    padding: 20,
  },
  configCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  configTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 8,
  },
  configBody: {
    fontSize: 14,
    lineHeight: 21,
    color: "#475569",
  },
  mono: {
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontWeight: "700",
    color: "#006633",
  },
});
