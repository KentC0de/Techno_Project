import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import AuthInput from '../../components/AuthInput';
import PrimaryButton from '../../components/PrimaryButton';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from '../../theme';
import { AUTH_GRADIENT, AUTH_OVERLAY_OPACITY } from '../../utils/authTheme';
import { LinearGradient } from 'expo-linear-gradient';

// Try to load the solar background image — fall back gracefully if missing
let loginBg = null;
try {
  loginBg = require('../../../assets/images/login-solar.jpg');
} catch (_) {
  loginBg = null;
}

export default function AdminLoginScreen({ navigation, route }) {
  const { signInWithRoleCheck } = useAuth();
  const { width } = useWindowDimensions();
  const isWide = width >= 900;

  // Set browser document title on web
  React.useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.title = 'Sign in • Kirahon Solar Power Plant';
    }
  }, []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // passwordRef not used since AuthInput doesn't forward refs; Enter on email
  // submits the form instead via returnKeyType="next" focus chain

  const handleLogin = async () => {
    setError('');
    if (!email.trim()) { setError('Please enter your email address.'); return; }
    if (!password) { setError('Please enter your password.'); return; }

    setLoading(true);
    try {
      await signInWithRoleCheck(email.trim().toLowerCase(), password, 'admin');
      // If there was a redirect return path stored in route or localStorage, handle it
      let returnPath = route?.params?.returnTo;
      if (!returnPath && Platform.OS === 'web' && typeof window !== 'undefined') {
        returnPath = window.sessionStorage?.getItem('pm_redirect_after_login');
        if (returnPath) {
          window.sessionStorage?.removeItem('pm_redirect_after_login');
          window.location.href = returnPath;
          return;
        }
      }
      // Otherwise AppNavigator automatically renders AdminRoot based on user.role === 'admin'
    } catch (err) {
      setError(err.message || 'Sign in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const form = (
    <View style={styles.formPanel}>
      <Text style={styles.portalLabel}>ENGINEER WORKSPACE</Text>
      <Text style={styles.welcomeHeading}>Welcome back</Text>
      <Text style={styles.welcomeSub}>Sign in with your administrator account.</Text>

      {error ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle" size={16} color="#DC2626" style={{ marginRight: 8, marginTop: 1 }} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <AuthInput
        variant="underline"
        label="Email"
        placeholder="Email address"
        value={email}
        hasError={Boolean(error)}
        onChangeText={(t) => { setEmail(t); setError(''); }}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="next"
        onSubmitEditing={() => { }}
      />
      <AuthInput
        variant="underline"
        label="Password"
        placeholder="••••••••"
        value={password}
        hasError={Boolean(error)}
        onChangeText={(t) => { setPassword(t); setError(''); }}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={handleLogin}
      />

      <PrimaryButton
        title="Sign In"
        onPress={handleLogin}
        loading={loading}
        disabled={loading}
        shape="rounded"
        style={styles.signInBtn}
      />

      <View style={styles.formFooter}>
        <Text style={styles.footerNote}>Kirahon Solar Power Plant - authorized personnel only</Text>
        <Text style={styles.footerCopy}>© USTP IT Student 2026. All rights reserved.</Text>
      </View>
    </View>
  );

  // --- WIDE LAYOUT (split panel) ---
  if (isWide) {
    return (
      <View style={styles.wideRoot}>
        {/* Left image panel */}
        <View style={styles.leftPanel}>
          {loginBg && (
            <Image source={loginBg} style={styles.bgImage} resizeMode="cover" />
          )}
          {/* Linear gradient overlay (or fallback if image missing) */}
          <LinearGradient
            colors={AUTH_GRADIENT}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[StyleSheet.absoluteFill, { opacity: loginBg ? AUTH_OVERLAY_OPACITY : 1 }]}
          />
          {/* Diagonal slice on the right edge */}
          <View style={styles.diagonalSlice} />
          {/* Content */}
          <View style={styles.leftContent}>
            <View style={styles.logoBox}>
              <Ionicons name="sunny" size={28} color="#142D4E" />
            </View>
            <Text style={styles.leftBrand}>KIRAHON</Text>
            <Text style={styles.leftBrandSub}>SOLAR POWER PLANT</Text>
            <Text style={styles.leftHeadline}>
              Preventive Maintenance Management System
            </Text>
            <Text style={styles.leftSub}>
              Schedules, daily reports, issues and the cleaning site map of the plant in one workspace.
            </Text>
          </View>
        </View>

        {/* Right form panel */}
        <View style={styles.rightPanel}>
          <ScrollView
            contentContainerStyle={styles.rightScroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.formWrapper}>{form}</View>
          </ScrollView>
        </View>
      </View>
    );
  }

  // --- NARROW LAYOUT (centered form) ---
  return (
    <ScrollView
      contentContainerStyle={styles.narrowScroll}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {/* Logo */}
      <View style={styles.narrowLogoRow}>
        <View style={styles.logoBox}>
          <Ionicons name="sunny" size={28} color="#142D4E" />
        </View>
        <Text style={styles.narrowBrand}>KIRAHON</Text>
        <Text style={styles.narrowBrandSub}>SOLAR POWER PLANT</Text>
      </View>
      {form}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // --- WIDE ---
  wideRoot: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.white,
  },
  leftPanel: {
    flex: 55,
    position: 'relative',
    overflow: 'hidden',
  },
  bgImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  // Diagonal slice — white wedge on right edge to create the angled split
  diagonalSlice: {
    position: 'absolute',
    top: -60,
    right: -40,
    width: 100,
    height: '130%',
    backgroundColor: colors.white,
    transform: [{ rotate: '6deg' }],
    zIndex: 2,
  },
  leftContent: {
    position: 'absolute',
    bottom: 60,
    left: 48,
    right: 80,
    zIndex: 3,
  },
  logoBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#F4C542',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  leftBrand: {
    color: colors.white,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 3,
  },
  leftBrandSub: {
    color: '#CBD5E1',
    fontSize: 11,
    letterSpacing: 3,
    marginTop: 2,
    marginBottom: 28,
  },
  leftHeadline: {
    color: colors.white,
    fontSize: 32,
    fontWeight: '800',
    lineHeight: 42,
    marginBottom: 14,
  },
  leftSub: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 15,
    lineHeight: 23,
  },

  rightPanel: {
    flex: 45,
    backgroundColor: colors.white,
  },
  rightScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  formWrapper: {
    width: '100%',
    maxWidth: 380,
  },

  // --- NARROW ---
  narrowScroll: {
    flexGrow: 1,
    paddingHorizontal: 28,
    paddingVertical: 56,
    backgroundColor: colors.white,
    justifyContent: 'center',
  },
  narrowLogoRow: {
    alignItems: 'center',
    marginBottom: 36,
  },
  narrowBrand: {
    marginTop: 10,
    fontSize: 22,
    fontWeight: '800',
    color: '#142D4E',
    letterSpacing: 3,
  },
  narrowBrandSub: {
    marginTop: 2,
    fontSize: 10,
    color: '#64748B',
    letterSpacing: 3,
  },

  // --- FORM ---
  formPanel: {
    width: '100%',
  },
  portalLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  welcomeHeading: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.dark,
    marginBottom: 6,
  },
  welcomeSub: {
    fontSize: 14,
    color: '#9CA3AF',
    marginBottom: 32,
    lineHeight: 20,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    marginBottom: 20,
  },
  errorText: {
    fontSize: 13,
    color: '#DC2626',
    fontWeight: '600',
    lineHeight: 18,
    flex: 1,
  },
  signInBtn: {
    marginTop: 28,
    marginBottom: 36,
  },
  formFooter: {
    alignItems: 'center',
  },
  footerNote: {
    fontSize: 12,
    color: '#9CA3AF',
    marginBottom: 4,
  },
  footerCopy: {
    fontSize: 11,
    color: '#9CA3AF',
  },
});
