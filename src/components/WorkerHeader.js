import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Platform, StatusBar as RNStatusBar, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useConnectionStatus } from '../context/ConnectionStatusContext';
import { useNotificationsContext } from '../context/NotificationsProvider';
import { useAction } from '../hooks/useAction';
import { useWorkerGroups } from '../hooks/useWorkerGroups';
import WorkerNotificationsModal from './WorkerNotificationsModal';

const NAVY = '#142D4E'; // same navy as the admin dashboard panels and table headers

// One header for every worker menu: avatar, screen title with "name • group", connection dot, bell.
export default function WorkerHeader({ title = '' }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const runAction = useAction();
  const { status: connStatus, lastCheckedTime } = useConnectionStatus();
  const { unreadCount } = useNotificationsContext();
  const [notifOpen, setNotifOpen] = useState(false);
  const { groups, groupByUser } = useWorkerGroups();
  const myGroupId = user?.id ? groupByUser?.[user.id] : null;
  const myGroup = myGroupId ? (groups || []).find((g) => g.id === myGroupId) : null;

  const topInset = Math.max(insets?.top || 0, Platform.OS === 'android' ? (RNStatusBar.currentHeight || 0) : 0);
  const fullName = (user?.full_name || '').trim();
  const firstName = fullName ? fullName.split(' ')[0] : (user?.email || '').split('@')[0] || 'Worker';

  const dotColor = connStatus === 'connected' ? '#10B981' : connStatus === 'checking' ? '#F59E0B' : '#EF4444';

  const handleStatusPress = () => {
    const msg =
      connStatus === 'connected'
        ? `Supabase connected - Live\nLast checked: ${lastCheckedTime || 'Just now'}`
        : connStatus === 'checking'
        ? 'Checking Supabase connection...'
        : 'Cannot reach Supabase (Offline / Demo Mode)';
    runAction({
      confirm: {
        title: 'Connection Status',
        message: msg,
        confirmText: 'OK',
        cancelText: 'Close',
        tone: 'default',
        icon: 'wifi-outline',
      },
    });
  };

  return (
    <View style={[styles.bar, { paddingTop: topInset + 10 }]}>
      <View style={styles.brand}>
        <Ionicons name="sunny" size={22} color="#FBBF24" />
      </View>
      <View style={styles.textWrap}>
        <Text style={styles.title} numberOfLines={1}>{title || 'Kirahon'}</Text>
      </View>
      <TouchableOpacity
        onPress={handleStatusPress}
        activeOpacity={0.7}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        accessibilityLabel="Connection status"
        style={styles.dotTouch}
      >
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.bell}
        onPress={() => setNotifOpen(true)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Notifications"
      >
        <Ionicons name="notifications-outline" size={21} color="#FFFFFF" />
        {unreadCount > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
          </View>
        ) : null}
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.profileBtn}
        onPress={() => navigation?.navigate?.('ProfileTab')}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Open profile"
      >
        <Text style={styles.avatarText}>{firstName.slice(0, 1).toUpperCase()}</Text>
      </TouchableOpacity>

      <WorkerNotificationsModal
        visible={notifOpen}
        onClose={() => setNotifOpen(false)}
        onSelectNotification={(notif) => {
          const reportDate = notif?.data?.report_date || notif?.due_date || notif?.data?.due_date;
          if (
            notif?.type === 'report_reviewed' ||
            notif?.type === 'report_returned' ||
            notif?.type === 'task_assigned'
          ) {
            navigation?.navigate?.('WorkerReviewReport', { reportDate });
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: NAVY,
  },
  brand: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  avatarText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  textWrap: { flex: 1, marginLeft: 12 },
  title: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  subtitle: { color: '#CBD5E1', fontSize: 12, marginTop: 1 },
  dotTouch: { paddingHorizontal: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)' },
  bell: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#DC2626',
    borderWidth: 2,
    borderColor: NAVY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', lineHeight: 12 },
});
