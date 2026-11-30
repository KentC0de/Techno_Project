import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import TaskStatusChip from './TaskStatusChip';
import { useTaskPhotoUrls } from '../lib/taskPhotos';
import { colors } from '../theme';

function formatSimpleTime(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export default function TaskCard({
  task,
  onToggleComplete,
  onOpen,
  openIssueCount = 0,
  canEdit = true,
  currentUserId = null,
  profileMap = null,
}) {
  const [lightboxUri, setLightboxUri] = useState(null);
  const [isExpanded, setIsExpanded] = useState(false);

  const {
    equipment,
    group,
    category,
    frequency,
    status = 'pending',
    notes,
    isOverdue,
    due_date,
    log,
  } = task;

  const photoPaths = Array.isArray(log?.photo_paths) ? log.photo_paths : [];
  const photoUrls = useTaskPhotoUrls(photoPaths);

  const taskState = task.taskState || (status === 'rejected' ? 'returned' : status);
  const isDraftCompleted = log?.status === 'draft' && log?.result !== 'issue';
  const isDraftIssue = log?.status === 'draft' && log?.result === 'issue';
  const isDraft = log?.status === 'draft';
  const isSubmitted = status === 'submitted';
  const isDone = status === 'done';
  const isReturned = status === 'rejected' || taskState === 'returned';
  const isPendingOrOverdue = status === 'pending' || status === 'overdue';

  // Submitter & Approver names
  const submitterName = log?.done_by
    ? (profileMap?.get ? profileMap.get(log.done_by) : profileMap?.[log.done_by]) || log.done_by_name || 'Worker'
    : 'Worker';

  const approverName = log?.approved_by || log?.reviewed_by
    ? (profileMap?.get ? profileMap.get(log.approved_by || log.reviewed_by) : profileMap?.[log.approved_by || log.reviewed_by]) || log.approved_by_name || 'Admin'
    : null;

  const isChecked = isDraft || isSubmitted || isDone;
  const canToggle = canEdit && !isSubmitted && !isDone && !!onToggleComplete;
  const isMyDraft = isDraft && log?.done_by && currentUserId && log.done_by === currentUserId;
  const hasNotesOrPhotos = !!notes || !!log?.notes || photoUrls.length > 0;

  return (
    <View
      style={[
        styles.card,
        isOverdue && isPendingOrOverdue && styles.overdueCard,
        isDone && styles.doneCard,
        isReturned && styles.rejectedCard,
      ]}
    >
      {/* Unit row (1-line equipment name, status pill, 3 icon buttons: check, warning, camera with 44px hit areas) */}
      <View style={styles.unitRowMain}>
        {/* Checkbox: temporary draft state only, never submits */}
        <TouchableOpacity
          style={[
            styles.checkbox,
            isChecked && styles.checkboxOn,
            !canToggle && styles.checkboxLocked,
          ]}
          onPress={() => canToggle && onToggleComplete && onToggleComplete(task)}
          disabled={!canToggle}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isChecked, disabled: !canToggle }}
          accessibilityLabel={`Mark ${equipment?.name || 'task'} as completed`}
        >
          {isChecked ? <Ionicons name="checkmark" size={18} color="#FFFFFF" /> : null}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.rowTap}
          onPress={() => (onOpen ? onOpen(task) : setIsExpanded((prev) => !prev))}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Open details for ${equipment?.name || 'task'}`}
        >
          <View style={styles.equipNameWrap}>
            <Text style={styles.equipmentName} numberOfLines={1} ellipsizeMode="tail">
              {equipment?.name || 'Equipment'}
            </Text>
            {openIssueCount > 0 && (
              <View style={styles.issuePill}>
                <Ionicons name="alert-circle" size={12} color="#B45309" />
                <Text style={styles.issuePillText}>{openIssueCount}</Text>
              </View>
            )}
          </View>
          {taskState !== 'pending' && taskState !== 'overdue' && !isDraftCompleted ? (
            <TaskStatusChip status={taskState} size="small" />
          ) : null}
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Expanded Details when row is tapped */}
      {isExpanded && (
        <View style={styles.expandedSection}>
          {category?.name ? (
            <Text style={styles.categorySubtext}>
              {category.code}. {category.name} {equipment?.area ? `• ${equipment.area}` : ''}
            </Text>
          ) : null}

          {/* Schedule Notes if any */}
          {notes ? (
            <View style={styles.adminNoteBox}>
              <Ionicons
                name="information-circle-outline"
                size={16}
                color={colors.primaryDark}
                style={{ marginRight: 6 }}
              />
              <Text style={styles.adminNoteText}>Schedule Note: {notes}</Text>
            </View>
          ) : null}

          {/* SUBMITTED STATE BANNER */}
          {isSubmitted && (
            <View style={styles.submittedBanner}>
              <Ionicons name="time-outline" size={16} color="#1C5089" style={{ marginRight: 6 }} />
              <Text style={styles.submittedBannerText}>
                Waiting for admin approval • Submitted by {submitterName}
                {log?.submitted_at || log?.done_at ? ` at ${formatSimpleTime(log.submitted_at || log.done_at)}` : ''}
              </Text>
            </View>
          )}

          {/* DONE / APPROVED STATE BANNER */}
          {isDone && (
            <View style={styles.doneBanner}>
              <Ionicons name="checkmark-circle" size={16} color="#15803D" style={{ marginRight: 6 }} />
              <Text style={styles.doneBannerText}>
                Done by {submitterName} - {approverName ? `approved by ${approverName}` : 'Approved'}
                {log?.approved_at || log?.reviewed_at ? ` at ${formatSimpleTime(log.approved_at || log.reviewed_at)}` : ''}
              </Text>
            </View>
          )}

          {/* REJECTED / RETURNED HIGHLIGHT BOX */}
          {isReturned && (
            <View style={styles.rejectedBox}>
              <View style={styles.rejectedBoxHeader}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" style={{ marginRight: 6 }} />
                <Text style={styles.rejectedBoxTitle}>Returned for Correction by Admin</Text>
              </View>
              <Text style={styles.rejectedReasonText}>
                Remarks: {log?.review_note || 'Please review and redo this maintenance task.'}
              </Text>
            </View>
          )}

          {/* Worker Log Note if any */}
          {log?.notes && !isReturned ? (
            <View
              style={[
                styles.logNoteBox,
                (isDraftIssue || taskState === 'issue') && styles.issueNoteBox,
              ]}
            >
              <Ionicons
                name={isDraftIssue || taskState === 'issue' ? 'warning-outline' : 'chatbubble-ellipses-outline'}
                size={16}
                color={isDraftIssue || taskState === 'issue' ? '#B45309' : colors.textSecondary}
                style={{ marginRight: 6 }}
              />
              <Text
                style={[
                  styles.logNoteText,
                  (isDraftIssue || taskState === 'issue') && styles.issueNoteText,
                ]}
              >
                Worker Note: {log.notes}
              </Text>
            </View>
          ) : null}

          {/* Photo thumbnails */}
          {photoUrls.length > 0 && (
            <View style={styles.photoThumbStrip}>
              {photoUrls.map((uri, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={styles.photoThumbTouch}
                  onPress={() => setLightboxUri(uri)}
                  activeOpacity={0.8}
                >
                  <Image source={{ uri }} style={styles.photoThumbImg} />
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      )}

      {/* Lightbox Modal */}
      {lightboxUri && (
        <Modal
          visible={!!lightboxUri}
          transparent
          animationType="fade"
          onRequestClose={() => setLightboxUri(null)}
        >
          <View style={styles.lightboxOverlay}>
            <TouchableOpacity
              style={styles.lightboxClose}
              onPress={() => setLightboxUri(null)}
            >
              <Ionicons name="close" size={28} color="#FFFFFF" />
            </TouchableOpacity>
            <Image
              source={{ uri: lightboxUri }}
              style={styles.lightboxImg}
              resizeMode="contain"
            />
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  overdueCard: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FFFBFB',
  },
  doneCard: {
    borderColor: '#C9DCF0',
    backgroundColor: '#F5F7FA',
  },
  rejectedCard: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FFFBFB',
  },
  checkbox: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.primary },
  checkboxLocked: { opacity: 0.55 },
  rowTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  issuePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginLeft: 6,
    backgroundColor: '#FEF3C7',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  issuePillText: { fontSize: 11, fontWeight: '700', color: '#92400E' },
  unitRowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    gap: 10,
  },
  equipNameWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 4,
  },
  equipmentName: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
    flexShrink: 1,
  },
  infoDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
    marginLeft: 6,
  },
  iconButtonsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  checkIconButton: {
    backgroundColor: colors.primary,
  },
  warningIconButton: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  cameraIconButton: {
    backgroundColor: '#F5F9FD',
    borderWidth: 1,
    borderColor: '#C9DCF0',
  },
  photoCountBadge: {
    position: 'absolute',
    top: 3,
    right: 3,
    backgroundColor: colors.primary,
    width: 14,
    height: 14,
    borderRadius: 7,
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoCountText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },
  undoIconTouch: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderDark,
    justifyContent: 'center',
    alignItems: 'center',
  },
  expandedSection: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  categorySubtext: {
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 6,
  },
  adminNoteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    marginBottom: 8,
  },
  adminNoteText: {
    fontSize: 12,
    color: colors.primaryDark,
    flex: 1,
  },
  submittedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F9FD',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    marginBottom: 8,
  },
  submittedBannerText: {
    fontSize: 12,
    color: '#1C5089',
    flex: 1,
  },
  doneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    marginBottom: 8,
  },
  doneBannerText: {
    fontSize: 12,
    color: '#15803D',
    flex: 1,
  },
  rejectedBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  rejectedBoxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  rejectedBoxTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  rejectedReasonText: {
    fontSize: 12,
    color: '#991B1B',
    lineHeight: 16,
  },
  logNoteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderLight,
    marginBottom: 8,
  },
  logNoteText: {
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
  },
  issueNoteBox: {
    backgroundColor: colors.dangerLight,
    borderColor: '#FCA5A5',
  },
  issueNoteText: {
    color: colors.danger,
    fontWeight: '600',
  },
  photoThumbStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
    marginBottom: 6,
  },
  photoThumbTouch: {
    width: 48,
    height: 48,
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  photoThumbImg: {
    width: '100%',
    height: '100%',
  },
  lightboxOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxClose: {
    position: 'absolute',
    top: 40,
    right: 20,
    zIndex: 10,
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxImg: {
    width: '90%',
    height: '80%',
  },
});
