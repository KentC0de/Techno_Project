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
export default function AuthHeroHeader({ title, onBack = null, rightLabel = '', onRightPress = null }) {
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.wrap}>
      {loginBg ? <Image source={loginBg} style={styles.bg} resizeMode="cover" /> : null}
      <LinearGradient
        colors={AUTH_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, { opacity: loginBg ? AUTH_OVERLAY_OPACITY : 1 }]}
      />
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
    </View>
  );
}

const styles = StyleSheet.create({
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
