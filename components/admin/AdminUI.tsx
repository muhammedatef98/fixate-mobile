/**
 * AdminUI.tsx — Shared admin UI primitives
 * Centralises headers, search bars, filter chips, status pills and empty
 * states so every admin screen looks and feels consistent.
 */
import React from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors, SPACING, BORDER_RADIUS } from '../../constants/theme';
import { safeBack } from '../../utils/navigation';
import { EmptyState } from '../ui/EmptyState';
import HeaderAction from '../ui/HeaderAction';
import ScreenHeader from '../ui/ScreenHeader';

/** Side space of admin lists; on a computer it lines up with the page title. */
export const ADMIN_GUTTER = Platform.OS === 'web' ? SPACING.lg : SPACING.m;

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AdminFilterChip<T extends string = string> {
  key: T;
  ar: string;
  en: string;
  count?: number;
}

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Map an order / verification / market status string to a visual tone. */
export function orderStatusTone(status: string): { tone: StatusTone; icon: string } {
  switch (status) {
    case 'completed':
    case 'approved':
    case 'active':
      return { tone: 'success', icon: 'checkmark-circle-outline' };
    case 'pending':
    case 'under_review':
    case 'awaiting_payment':
      return { tone: 'warning', icon: 'time-outline' };
    case 'cancelled':
    case 'rejected':
    case 'suspended':
      return { tone: 'danger', icon: 'close-circle-outline' };
    case 'confirmed':
    case 'accepted':
    case 'picking_up':
    case 'diagnosing':
    case 'repairing':
    case 'testing':
    case 'delivering':
      return { tone: 'info', icon: 'sync-outline' };
    default:
      return { tone: 'neutral', icon: 'ellipse-outline' };
  }
}

const TONE_COLORS: Record<'light' | 'dark', Record<StatusTone, { bg: string; text: string }>> = {
  light: {
    success: { bg: '#D1FAE5', text: '#065F46' },
    warning: { bg: '#FEF3C7', text: '#92400E' },
    danger: { bg: '#FEE2E2', text: '#991B1B' },
    info: { bg: '#DBEAFE', text: '#1E40AF' },
    neutral: { bg: '#EEF1F4', text: '#374151' },
  },
  dark: {
    success: { bg: '#10B98126', text: '#6EE7B7' },
    warning: { bg: '#F59E0B26', text: '#FCD34D' },
    danger: { bg: '#EF444426', text: '#FCA5A5' },
    info: { bg: '#3B82F626', text: '#93C5FD' },
    neutral: { bg: '#FFFFFF14', text: '#CBD5E1' },
  },
};

// ─── AdminScreenHeader ────────────────────────────────────────────────────────

interface AdminScreenHeaderProps {
  title: string;
  subtitle?: string;
  rightIcon?: keyof typeof Ionicons.glyphMap;
  rightLabel?: string;
  onRightPress?: () => void;
}

export function AdminScreenHeader({
  title,
  subtitle,
  rightIcon,
  rightLabel,
  onRightPress,
}: AdminScreenHeaderProps) {
  return (
    <ScreenHeader
      title={title}
      subtitle={subtitle}
      onBack={() => safeBack('/admin')}
      right={
        rightIcon && onRightPress ? (
          <HeaderAction icon={rightIcon} onPress={onRightPress} accessibilityLabel={rightLabel ?? title} isPrimary />
        ) : null
      }
    />
  );
}

// ─── AdminSearchBar ───────────────────────────────────────────────────────────

interface AdminSearchBarProps {
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  resultCount?: number;
}

export function AdminSearchBar({
  value,
  onChangeText,
  placeholder,
  resultCount,
}: AdminSearchBarProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';

  return (
    <View
      style={[
        styles.searchWrap,
        {
          backgroundColor: COLORS.card,
          borderColor: COLORS.border,
          flexDirection: isRTL ? 'row-reverse' : 'row',
        },
      ]}
    >
      <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
      <TextInput
        style={[styles.searchInput, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder ?? (isRTL ? 'بحث…' : 'Search…')}
        placeholderTextColor={COLORS.textSecondary}
        returnKeyType="search"
        clearButtonMode="while-editing"
      />
      {resultCount !== undefined && (
        <Text style={[styles.searchCount, { color: COLORS.textSecondary }]}>{resultCount}</Text>
      )}
    </View>
  );
}

// ─── AdminFilterChips ─────────────────────────────────────────────────────────

interface AdminFilterChipsProps<T extends string> {
  filters: AdminFilterChip<T>[];
  value: T;
  onChange: (v: T) => void;
}

export function AdminFilterChips<T extends string>({
  filters,
  value,
  onChange,
}: AdminFilterChipsProps<T>) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const scrollRef = React.useRef<ScrollView>(null);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      // RTL-correct opening position: with `row-reverse` the first chip ("الكل")
      // sits at the rightmost edge, but a horizontal ScrollView still opens at
      // offset 0 (the left). Jumping to the content end on layout makes the row
      // open showing the first/main chips on the right, as RTL users expect.
      // No-op when the chips fit without scrolling.
      onContentSizeChange={() => {
        if (isRTL) scrollRef.current?.scrollToEnd({ animated: false });
      }}
      // Fixed-height container prevents the bar from jittering when chip
      // counts update (e.g. "Pending (12)" → "Pending (3)" used to shift
      // the row height by 1–2px because padding was driving height).
      style={styles.chipsScroll}
      contentContainerStyle={[styles.chipsRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}
    >
      {filters.map((f) => {
        const active = f.key === value;
        return (
          <TouchableOpacity
            key={f.key}
            onPress={() => onChange(f.key)}
style={[
              styles.chip,
              active
                ? { backgroundColor: COLORS.text, borderColor: COLORS.text }
                : { backgroundColor: COLORS.card, borderColor: COLORS.border },
            ]}
            activeOpacity={0.85}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
          >
            <Text
              numberOfLines={1}
              // Android measures a chip's text BEFORE the active bold weight is
              // swapped in, so a shrinkable label ends up ellipsized ("لابتو…").
              // flexShrink: 0 + no ellipsis lets the chip grow to the real word.
              ellipsizeMode="clip"
              style={[
                styles.chipText,
                { color: active ? COLORS.background : COLORS.text },
              ]}
            >
              {isRTL ? f.ar : f.en}
              {f.count !== undefined ? <Text style={{ opacity: 0.6 }}>{`  ${f.count}`}</Text> : null}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

// ─── AdminStatusPill ──────────────────────────────────────────────────────────

interface AdminStatusPillProps {
  label: string;
  tone: StatusTone;
  icon?: string;
}

export function AdminStatusPill({ label, tone, icon }: AdminStatusPillProps) {
  const { isDark } = useApp();
  const tones = TONE_COLORS[isDark ? 'dark' : 'light'];
  const { bg, text } = tones[tone] ?? tones.neutral;
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      {!!icon && <Ionicons name={icon as any} size={12} color={text} style={{ marginRight: 3 }} />}
      <Text style={[styles.pillText, { color: text }]}>{label}</Text>
    </View>
  );
}

// ─── AdminEmptyState ──────────────────────────────────────────────────────────

interface AdminEmptyStateProps {
  icon?: string;
  title: string;
  body?: string;
  ctaLabel?: string;
  onCtaPress?: () => void;
  variant?: 'default' | 'error';
}

export function AdminEmptyState({
  icon = 'information-outline',
  title,
  body,
  ctaLabel,
  onCtaPress,
  variant = 'default',
}: AdminEmptyStateProps) {
  return (
    <EmptyState
      icon={icon as any}
      title={title}
      description={body}
      actionLabel={ctaLabel}
      onAction={onCtaPress}
      tone={variant}
    />
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({

  // Search
  searchWrap: {
    alignItems: 'center',
    gap: 8,
    marginHorizontal: SPACING.lg,
    marginVertical: SPACING.sm,
    paddingHorizontal: 12,
    height: 48,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
  },
  searchInput: { flex: 1, fontSize: 15 },
  searchCount: { fontSize: 12 },

  // Chips — geometry mirrors app/market.tsx deviceChip so the admin
  // filter row reads as part of the same design language and stays
  // dimensionally stable across count changes.
  chipsScroll: {
    // Headroom for the taller Arabic line box on Android (chips are minHeight
    // 40 + 6px vertical padding, inside a row with 10px padding). The old 64px
    // cap cropped the bottom of Arabic chips.
    maxHeight: 76,
  },
  chipsRow: {
    // flexGrow lets the row fill the scroll width so RTL (row-reverse) chips
    // pack to the right edge instead of bunching on the left when they fit.
    flexGrow: 1,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 10,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    // minHeight, not a hard height: Arabic labels have a taller line box than
    // Latin ones once includeFontPadding is on (see chipText), and a fixed 40px
    // box clipped their ascenders/descenders on Android.
    minHeight: 40,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.full,
    borderWidth: 1,
    flexShrink: 0,
  },
  chipText: {
    fontWeight: '600',
    fontSize: 14,
    flexShrink: 0,
    // Android-only text hygiene. `includeFontPadding: false` (the old value)
    // strips the font's ascent/descent padding, which cuts the tops and tails
    // off Arabic glyphs; negative letterSpacing makes Android under-measure the
    // line and drop the final character. Both are the "the filter word isn't
    // fully showing" bug. iOS ignores includeFontPadding and measures the
    // tighter tracking correctly, so it keeps the original look.
    ...Platform.select({
      android: { includeFontPadding: true, textAlignVertical: 'center' as const },
      default: { },
    }),
  },

  // Status pill
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pillText: { fontSize: 11, fontWeight: '700' },
});

// ─── Card shadow token ────────────────────────────────────────────────────────
export const ADMIN_CARD_SHADOW = Platform.select({
  ios: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
  },
  android: { elevation: 2 },
  default: {},
}) as object;

// ─── adminTimeAgo ─────────────────────────────────────────────────────────────
export function adminTimeAgo(iso: string, isRTL: boolean): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return isRTL ? 'الآن' : 'just now';
  if (mins < 60) return isRTL ? `منذ ${mins} د` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return isRTL ? `منذ ${hrs} س` : `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return isRTL ? `منذ ${days} ي` : `${days}d ago`;
}

// ─── AdminSectionLabel ────────────────────────────────────────────────────────
interface AdminSectionLabelProps {
  icon: string;
  text: string;
  hint?: string;
}
export function AdminSectionLabel({ icon, text, hint }: AdminSectionLabelProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  return (
    <View style={[sl.wrap, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
      <MaterialCommunityIcons name={icon as any} size={16} color={COLORS.primary} />
      <Text style={[sl.text, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}>
        {text}
      </Text>
      {hint ? (
        <Text
          style={[sl.hint, { color: COLORS.textSecondary, textAlign: isRTL ? 'right' : 'left' }]}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
const sl = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 6, marginTop: 20, marginBottom: 10 },
  text: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  hint: { fontSize: 11, fontWeight: '600' },
});

// ─── AdminStatTile ────────────────────────────────────────────────────────────
interface AdminStatTileProps {
  icon: string;
  label: string;
  value: string;
  color: string;
  loading?: boolean;
  hint?: string;
  onPress?: () => void;
}
export function AdminStatTile({
  icon,
  label,
  value,
  color,
  loading,
  hint,
  onPress,
}: AdminStatTileProps) {
  const { isDark, language } = useApp();
  const COLORS = getColors(isDark);
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={onPress ? 0.8 : 1}
      style={[
        st.tile,
        { backgroundColor: COLORS.card, borderColor: COLORS.border, alignItems: language === 'ar' ? 'flex-end' : 'flex-start' },
        ADMIN_CARD_SHADOW,
      ]}
    >
      <View style={[st.iconWrap, { backgroundColor: color + '18' }]}>
        <MaterialCommunityIcons name={icon as any} size={20} color={color} />
      </View>
      {loading ? (
        <ActivityIndicator color={color} style={{ marginTop: 8 }} />
      ) : (
        <Text style={[st.value, { color: COLORS.text }]}>{value}</Text>
      )}
      <Text style={[st.label, { color: COLORS.textSecondary }]} numberOfLines={2}>
        {label}
      </Text>
      {hint ? (
        <Text style={[st.hint, { color }]} numberOfLines={1}>
          {hint}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}
const st = StyleSheet.create({
  tile: {
    flexGrow: 1,
    // Two per row on a phone, as many as fit on a computer.
    flexBasis: Platform.OS === 'web' ? 200 : '45%',
    borderRadius: BORDER_RADIUS.lg,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: { fontSize: 22, fontWeight: '700', marginTop: 6, },
  label: { fontSize: 12, fontWeight: '600', lineHeight: 16 },
  hint: { fontSize: 11, fontWeight: '700', marginTop: 2 },
});

// ─── AdminActionCard ──────────────────────────────────────────────────────────
interface AdminActionCardProps {
  icon: string;
  iconColor: string;
  title: string;
  subtitle: string;
  badge?: number;
  onPress: () => void;
}
export function AdminActionCard({
  icon,
  iconColor,
  title,
  subtitle,
  badge,
  onPress,
}: AdminActionCardProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.82}
      style={[
        ac.card,
        {
          backgroundColor: COLORS.card,
          borderColor: COLORS.border,
          flexDirection: isRTL ? 'row-reverse' : 'row',
        },
        ADMIN_CARD_SHADOW,
      ]}
    >
      <View style={[ac.iconWrap, { backgroundColor: iconColor + '18' }]}>
        <MaterialCommunityIcons name={icon as any} size={22} color={iconColor} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[ac.title, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}>
          {title}
        </Text>
        <Text
          style={[ac.sub, { color: COLORS.textSecondary, textAlign: isRTL ? 'right' : 'left' }]}
          numberOfLines={2}
        >
          {subtitle}
        </Text>
      </View>
      {(badge ?? 0) > 0 ? (
        <View style={[ac.badge, { backgroundColor: iconColor }]}>
          <Text style={ac.badgeText}>{badge}</Text>
        </View>
      ) : null}
      <Ionicons
        name={isRTL ? 'chevron-back' : 'chevron-forward'}
        size={18}
        color={COLORS.textLight ?? COLORS.textSecondary}
      />
    </TouchableOpacity>
  );
}
const ac = StyleSheet.create({
  card: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    padding: 14,
    marginBottom: 10,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  badge: {
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});

// ─── AdminAttentionBar ────────────────────────────────────────────────────────
interface AdminAttentionBarProps {
  count: number;
  title: string;
  body: string;
  ctaLabel: string;
  onPress: () => void;
}
export function AdminAttentionBar({
  count,
  title,
  body,
  ctaLabel,
  onPress,
}: AdminAttentionBarProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  if (!count || count <= 0) return null;
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      style={[
        ab.bar,
        { flexDirection: isRTL ? 'row-reverse' : 'row', backgroundColor: COLORS.warningSoft, borderColor: COLORS.warning },
      ]}
    >
      <MaterialCommunityIcons name="alert-circle-outline" size={22} color="#f59e0b" />
      <View style={{ flex: 1 }}>
        <Text style={[ab.title, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}>{title}</Text>
        {body ? (
          <Text style={[ab.body, { color: COLORS.textSecondary, textAlign: isRTL ? 'right' : 'left' }]} numberOfLines={2}>
            {body}
          </Text>
        ) : null}
      </View>
      <View style={ab.cta}>
        <Text style={ab.ctaText}>{ctaLabel}</Text>
      </View>
    </TouchableOpacity>
  );
}
const ab = StyleSheet.create({
  bar: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    gap: 10,
  },
  title: { fontSize: 13, fontWeight: '700' },
  body: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  cta: { backgroundColor: '#f59e0b', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  ctaText: { color: '#fff', fontWeight: '700', fontSize: 12 },
});

// ─── AdminQuickAction ─────────────────────────────────────────────────────────
interface AdminQuickActionProps {
  icon: string;
  label: string;
  badge?: number;
  color: string;
  onPress: () => void;
}
export function AdminQuickAction({ icon, label, badge, color, onPress }: AdminQuickActionProps) {
  const { isDark } = useApp();
  const COLORS = getColors(isDark);
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={[
        qa.wrap,
        { backgroundColor: COLORS.card, borderColor: COLORS.border },
        ADMIN_CARD_SHADOW,
      ]}
    >
      <View style={[qa.iconWrap, { backgroundColor: color + '18' }]}>
        <MaterialCommunityIcons name={icon as any} size={22} color={color} />
        {(badge ?? 0) > 0 ? (
          <View style={[qa.badge, { backgroundColor: color }]}>
            <Text style={qa.badgeText}>{badge! > 99 ? '99+' : badge}</Text>
          </View>
        ) : null}
      </View>
      <Text style={[qa.label, { color: COLORS.textSecondary }]} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </Text>
    </TouchableOpacity>
  );
}
const qa = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  iconWrap: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  label: { fontSize: 11, fontWeight: '700', textAlign: 'center' },
});

// ─── AdminActivityRow ─────────────────────────────────────────────────────────
interface AdminActivityRowProps {
  icon: string;
  iconColor: string;
  title: string;
  meta: string;
  time: string;
  onPress?: () => void;
}
export function AdminActivityRow({
  icon,
  iconColor,
  title,
  meta,
  time,
  onPress,
}: AdminActivityRowProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={onPress ? 0.8 : 1}
      style={[
        arRow.row,
        {
          backgroundColor: COLORS.card,
          borderColor: COLORS.border,
          flexDirection: isRTL ? 'row-reverse' : 'row',
        },
        ADMIN_CARD_SHADOW,
      ]}
    >
      <View style={[arRow.iconWrap, { backgroundColor: iconColor + '18' }]}>
        <MaterialCommunityIcons name={icon as any} size={18} color={iconColor} />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={[arRow.title, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}
          numberOfLines={1}
        >
          {title}
        </Text>
        <Text
          style={[arRow.meta, { color: COLORS.textSecondary, textAlign: isRTL ? 'right' : 'left' }]}
          numberOfLines={1}
        >
          {meta}
        </Text>
      </View>
      <Text style={[arRow.time, { color: COLORS.textLight ?? COLORS.textSecondary }]}>{time}</Text>
    </TouchableOpacity>
  );
}
const arRow = StyleSheet.create({
  row: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.sm,
    padding: 12,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 14, fontWeight: '700' },
  meta: { fontSize: 12, marginTop: 2 },
  time: { fontSize: 11, fontWeight: '600' },
});
