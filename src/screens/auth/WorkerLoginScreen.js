import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import AuthInput from '../../components/AuthInput';
import PrimaryButton from '../../components/PrimaryButton';
import AuthHeroHeader from '../../components/AuthHeroHeader';
import { AUTH_BG } from '../../utils/authTheme';
import { colors } from '../../theme';

export default function WorkerLoginScreen({ navigation }) {
  const { signInWithRoleCheck } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async () => {
    setError('');
    if (!email.trim()) { setError('Please enter your email address.'); return; }
    if (!password) { setError('Please enter your password.'); return; }

    setLoading(true);
    try {
      await signInWithRoleCheck(email.trim().toLowerCase(), password, 'worker');
      // AuthContext sets user → AppNavigator redirects to WorkerRoot automatically
    } catch (err) {
      if (err.message !== 'ACCOUNT_DISABLED' && err.code !== 'ACCOUNT_DISABLED') {
        setError(err.message || 'Sign in failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <AuthHeroHeader
            title={'Sign in to\nContinue'}
            onBack={navigation?.canGoBack && navigation.canGoBack() ? () => navigation.goBack() : null}
            rightLabel="Sign up"
            onRightPress={() => navigation.navigate('WorkerSignUp')}
          />

          <View style={styles.body}>
            <Text style={styles.heading}>Sign in</Text>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" style={{ marginRight: 8, marginTop: 1 }} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <AuthInput
              variant="pill"
              placeholder="Enter your email"
              value={email}
              hasError={Boolean(error)}
              onChangeText={(t) => { setEmail(t); setError(''); }}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="next"
            />
            <AuthInput
              variant="pill"
              placeholder="Enter your password"
              value={password}
              hasError={Boolean(error)}
              onChangeText={(t) => { setPassword(t); setError(''); }}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={handleLogin}
            />

            <View style={styles.rememberRow}>
              <TouchableOpacity
                style={styles.checkRow}
                onPress={() => setRememberMe(!rememberMe)}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <View style={[styles.checkbox, rememberMe && styles.checkboxChecked]}>
                  {rememberMe && <Ionicons name="checkmark" size={12} color={colors.white} />}
                </View>
                <Text style={styles.rememberText}>Remember me</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => navigation.navigate('ForgotPassword')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.link}>Forgot password?</Text>
              </TouchableOpacity>
            </View>

            <PrimaryButton
              title="Sign in"
              onPress={handleLogin}
              loading={loading}
              disabled={loading}
              shape="rounded"
              style={styles.btn}
            />

            <View style={styles.signUpRow}>
              <Text style={styles.signUpText}>Don't have an account? </Text>
              <TouchableOpacity onPress={() => navigation.navigate('WorkerSignUp')}>
                <Text style={[styles.signUpText, styles.link, { fontWeight: '700' }]}>Sign up</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </TouchableWithoutFeedback>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: AUTH_BG },
  scroll: { flexGrow: 1 },
  body: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 40 },
  heading: { fontSize: 24, fontWeight: '800', color: '#202B3C', marginBottom: 18 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    marginBottom: 14,
  },
  errorText: { fontSize: 13, color: '#DC2626', fontWeight: '600', lineHeight: 18, flex: 1 },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 18,
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  rememberText: { fontSize: 13, color: '#475569' },
  link: { color: colors.primary, fontSize: 13, fontWeight: '600' },
  btn: { marginBottom: 24 },
  signUpRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  signUpText: { fontSize: 14, color: '#64748B' },
});
