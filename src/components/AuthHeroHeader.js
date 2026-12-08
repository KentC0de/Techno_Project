import React from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AUTH_GRADIENT, AUTH_OVERLAY_OPACITY, AUTH_ACCENT } from '../utils/authTheme';

// Same solar photo as the admin login page - falls back to the plain gradient if missing.
let loginBg = null;
try {
  loginBg = require('../../assets/images/login-solar.jpg');
} catch (_) {
  loginBg = null;
}

// Rounded header block used by the worker Sign in / Create account screens.
// centerLogo: shows the logo centered (no title, no right link) for the main Sign in screen.
export default function AuthHeroHeader({
  title = '',
  onBack = null,
  rightLabel = '',
  onRightPress = null,
  centerLogo = false,
}) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.wrap, centerLogo && styles.wrapFlat]}>
      {loginBg ? <Image source={loginBg} style={styles.bg} resizeMode="cover" /> : null}
      <LinearGradient
        colors={AUTH_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, { opacity: loginBg ? (centerLogo ? 0.62 : AUTH_OVERLAY_OPACITY) : 1 }]}
      />
      {centerLogo ? (
        <View style={[styles.logoContent, { paddingTop: insets.top + 14 }]}>
          {onBack ? (
            <TouchableOpacity
              style={[styles.backBtn, styles.backAbs, { top: insets.top + 14 }]}
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="chevron-back" size={22} color="#142D4E" />
            </TouchableOpacity>
          ) : null}
          <View style={styles.logoBox}>
            <Ionicons name="sunny" size={38} color="#142D4E" />
          </View>
          <Text style={styles.logoText}>KIRAHON</Text>
          <Text style={styles.logoSub}>SOLAR POWER PLANT</Text>
        </View>
      ) : (
      <View style={[styles.content, { paddingTop: insets.top + 14 }]}>
        <View style={styles.topRow}>
          {onBack ? (
            <TouchableOpacity
              style={styles.backBtn}
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="chevron-back" size={22} color="#142D4E" />
            </TouchableOpacity>
          ) : (
            <View style={styles.brandMark}>
              <Ionicons name="sunny" size={22} color="#142D4E" />
            </View>
          )}
          {rightLabel ? (
            <TouchableOpacity
              onPress={onRightPress}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
            >
              <Text style={styles.rightLabel}>{rightLabel}</Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.brandText}>KIRAHON</Text>
          )}
        </View>
        <Text style={styles.title}>{title}</Text>
      </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapFlat: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  logoContent: {
    minHeight: 270,
    paddingHorizontal: 20,
    paddingBottom: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backAbs: { position: 'absolute', left: 20, zIndex: 2 },
  logoBox: {
    width: 76,
    height: 76,
    borderRadius: 20,
    backgroundColor: AUTH_ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  logoText: { color: '#FFFFFF', fontSize: 26, fontWeight: '800', letterSpacing: 5 },
  logoSub: { color: '#E2E8F0', fontSize: 11, fontWeight: '600', letterSpacing: 3, marginTop: 4 },
  wrap: {
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    overflow: 'hidden',
    backgroundColor: '#142D4E',
  },
  bg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
  content: { paddingHorizontal: 20, paddingBottom: 36, minHeight: 250 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: AUTH_ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', letterSpacing: 3 },
  rightLabel: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  title: {
    marginTop: 26,
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '800',
    lineHeight: 42,
    textAlign: 'center',
  },
});
