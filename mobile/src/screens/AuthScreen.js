import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { isClerkAPIResponseError, useSignIn, useSignUp } from "@clerk/clerk-expo";
import { SafeAreaView } from "react-native-safe-area-context";

function extractClerkError(err) {
  if (isClerkAPIResponseError(err)) {
    return err.errors?.[0]?.longMessage || err.errors?.[0]?.message || "Authentication failed.";
  }
  return err?.message || "Something went wrong. Please try again.";
}

export default function AuthScreen() {
  const { signIn, setActive: setSignInActive, isLoaded: signInLoaded } = useSignIn();
  const { signUp, setActive: setSignUpActive, isLoaded: signUpLoaded } = useSignUp();

  const [mode, setMode] = useState("signIn"); // "signIn" | "signUp"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [pendingVerification, setPendingVerification] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSignIn() {
    if (!signInLoaded || loading) return;
    setError("");
    setLoading(true);
    try {
      const attempt = await signIn.create({
        identifier: email.trim(),
        password,
      });

      if (attempt.status === "complete") {
        await setSignInActive({ session: attempt.createdSessionId });
      } else {
        setError("Additional verification is required. Please check your Clerk settings.");
      }
    } catch (err) {
      setError(extractClerkError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleSignUp() {
    if (!signUpLoaded || loading) return;
    setError("");
    setLoading(true);
    try {
      await signUp.create({
        emailAddress: email.trim(),
        password,
      });
      await signUp.prepareEmailAddressVerification({ strategy: "email_code" });
      setPendingVerification(true);
    } catch (err) {
      setError(extractClerkError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyEmail() {
    if (!signUpLoaded || loading) return;
    setError("");
    setLoading(true);
    try {
      const attempt = await signUp.attemptEmailAddressVerification({
        code: verificationCode.trim(),
      });

      if (attempt.status === "complete") {
        await setSignUpActive({ session: attempt.createdSessionId });
      } else {
        setError("Verification incomplete. Double-check the code and try again.");
      }
    } catch (err) {
      setError(extractClerkError(err));
    } finally {
      setLoading(false);
    }
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setPendingVerification(false);
    setVerificationCode("");
    setError("");
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.brandHeader}>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>GMU</Text>
            </View>
            <Text style={styles.title}>Rate My Professor</Text>
            <Text style={styles.subtitle}>
              Find the best George Mason University professors for your courses
            </Text>
          </View>

          <View style={styles.card}>
            {pendingVerification ? (
              <>
                <Text style={styles.cardTitle}>Verify your email</Text>
                <Text style={styles.helperText}>
                  Enter the verification code sent to {email.trim()}.
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="6-digit verification code"
                  placeholderTextColor="#94A3B8"
                  keyboardType="number-pad"
                  value={verificationCode}
                  onChangeText={setVerificationCode}
                />
                {!!error && <Text style={styles.errorText}>{error}</Text>}
                <Pressable
                  style={[styles.primaryButton, loading && styles.disabledButton]}
                  onPress={handleVerifyEmail}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Verify & Continue</Text>
                  )}
                </Pressable>
                <Pressable
                  style={styles.linkButton}
                  onPress={() => setPendingVerification(false)}
                >
                  <Text style={styles.linkText}>Back to Sign Up</Text>
                </Pressable>
              </>
            ) : (
              <>
                <View style={styles.tabRow}>
                  <Pressable
                    style={[styles.tab, mode === "signIn" && styles.activeTab]}
                    onPress={() => switchMode("signIn")}
                  >
                    <Text style={[styles.tabText, mode === "signIn" && styles.activeTabText]}>
                      Sign In
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[styles.tab, mode === "signUp" && styles.activeTab]}
                    onPress={() => switchMode("signUp")}
                  >
                    <Text style={[styles.tabText, mode === "signUp" && styles.activeTabText]}>
                      Sign Up
                    </Text>
                  </Pressable>
                </View>

                <Text style={styles.label}>Email</Text>
                <TextInput
                  style={styles.input}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  placeholder="netid@gmu.edu"
                  placeholderTextColor="#94A3B8"
                  value={email}
                  onChangeText={setEmail}
                />

                <Text style={styles.label}>Password</Text>
                <TextInput
                  style={styles.input}
                  secureTextEntry
                  placeholder="Enter your password"
                  placeholderTextColor="#94A3B8"
                  value={password}
                  onChangeText={setPassword}
                />

                {!!error && <Text style={styles.errorText}>{error}</Text>}

                <Pressable
                  style={[styles.primaryButton, loading && styles.disabledButton]}
                  onPress={mode === "signIn" ? handleSignIn : handleSignUp}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryButtonText}>
                      {mode === "signIn" ? "Sign In" : "Create Account"}
                    </Text>
                  )}
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F4F7F5",
  },
  flex: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
  },
  brandHeader: {
    alignItems: "center",
    marginBottom: 24,
  },
  badge: {
    backgroundColor: "#006633",
    borderColor: "#FFCC33",
    borderWidth: 2,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 12,
  },
  badgeText: {
    color: "#FFCC33",
    fontWeight: "800",
    fontSize: 16,
    letterSpacing: 1,
  },
  title: {
    fontSize: 26,
    fontWeight: "800",
    color: "#0F172A",
  },
  subtitle: {
    marginTop: 6,
    fontSize: 14,
    color: "#475569",
    textAlign: "center",
    lineHeight: 20,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  tabRow: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    padding: 4,
    marginBottom: 16,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  activeTab: {
    backgroundColor: "#FFFFFF",
  },
  tabText: {
    fontWeight: "600",
    color: "#64748B",
  },
  activeTabText: {
    color: "#006633",
  },
  cardTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#0F172A",
    marginBottom: 6,
  },
  helperText: {
    fontSize: 14,
    color: "#475569",
    marginBottom: 14,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
    marginBottom: 6,
    marginTop: 8,
  },
  input: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: "#0F172A",
  },
  errorText: {
    marginTop: 12,
    color: "#DC2626",
    fontSize: 13,
    lineHeight: 18,
  },
  primaryButton: {
    marginTop: 18,
    backgroundColor: "#006633",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  disabledButton: {
    opacity: 0.7,
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 15,
  },
  linkButton: {
    marginTop: 14,
    alignItems: "center",
  },
  linkText: {
    color: "#006633",
    fontWeight: "600",
    fontSize: 14,
  },
});
