import React from 'react';
import { View, StyleSheet, Platform } from 'react-native';

// A modal that is drawn as a plain overlay inside the page instead of a native/portal Modal.
// Why: the app's confirmation and loading dialogs are real Modals. A form opened in another real
// Modal would sit on top of them, so the user had to close the form to see the confirmation.
// As an overlay, the form stays open and the confirmation always appears above it.
export default function FloatingModal({ visible, children }) {
  if (!visible) return null;
  return <View style={styles.overlay}>{children}</View>;
}

const styles = StyleSheet.create({
  overlay: {
    position: Platform.OS === 'web' ? 'fixed' : 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
  },
});
