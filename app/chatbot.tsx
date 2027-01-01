import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  SafeAreaView,
  StatusBar,
  Image,
  ActivityIndicator,
  Alert,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useRouter } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../contexts/AppContext';
import { getColors, SPACING, BORDER_RADIUS } from '../constants/theme';
import { RTLIonicon } from '../components/RTLIcon';
import { safeBack } from '../utils/navigation';
import { useAuth } from '../contexts/AuthContext';
import {
  askAssistant,
  prepareAssistantImage,
  type AssistantImage,
  type AssistantTurn,
} from '../services/aiAssistantService';
import { FAQ_CATEGORIES, type Faq } from '../constants/faqs';
import { useFaqs } from '../hooks/useAppContent';
import ChatHeader from '../components/ui/ChatHeader';

interface Message {
  id: string;
  text: string;
  isBot: boolean;
  /** When set, the bubble shows a "talk to support" action. */
  offerHandoff?: boolean;
  /** Damage photo attached to a user message (local URI, shown in the bubble). */
  imageUri?: string;
  /** Part of the AI conversation (sent to / answered by the AI assistant). */
  ai?: boolean;
  /** Show "sign in to use the AI assistant". */
  loginCta?: boolean;
  timestamp: Date;
}

/**
 * Words that signal a device fault (not an app question). A message with any
 * of them goes to the AI repair assistant even if it also brushes an FAQ
 * keyword like "جوال" / "phone".
 */
const DEVICE_FAULT_HINTS = [
  'شاش', 'مكسور', 'انكسر', 'كسر', 'بطاري', 'منتفخ', 'انتفاخ', 'يشحن', 'الشحن', 'سماع', 'مايك',
  'كامير', 'عدس', 'ماء', 'موية', 'مويه', 'سقط', 'طاح', 'خطوط', 'يعلق', 'معلق', 'حرار', 'سخون',
  'يطفي', 'ما يفتح', 'لا يفتح', 'ما يشتغل', 'لا يعمل', 'عطل', 'خربان', 'بايظ', 'باظ', 'تهنيج', 'يهنج',
  'screen', 'crack', 'broken', 'batter', 'swell', 'charging', "won't charge", 'water', 'camera',
  'speaker', 'microphone', 'overheat', 'hot', 'dead', "won't turn on", 'not working', 'frozen',
  'boot', 'lines on', 'flicker',
];

const HANDOFF_KEYWORDS = [
  'human', 'agent', 'support', 'representative', 'person', 'help me',
  'موظف', 'دعم', 'خدمة العملاء', 'شخص', 'مساعدة',
];

export default function ChatbotScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const styles = makeStyles(COLORS, isRTL);
  const scrollViewRef = useRef<ScrollView>(null);
  const faqs = useFaqs();

  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      text: isRTL
        ? 'مرحباً! أنا مساعد Fixate الذكي. جهازك فيه مشكلة؟ صف العطل أو أرسل صورة له 📷 وسأشخّصه لك وأقترح الحل. وتقدر كمان تسألني عن الطلبات، الدفع، الضمان، التوصيل، السوق أو حسابك.'
        : "Hi! I'm the Fixate assistant. Something wrong with your device? Describe the problem or send a photo 📷 and I'll diagnose it and suggest a fix. You can also ask about orders, payment, warranty, delivery, the marketplace or your account.",
      isBot: true,
      timestamp: new Date(),
    },
  ]);
  const [inputText, setInputText] = useState('');
  // FEAT-03 — the quick questions stay visible & tappable the whole session.
  // Track the last-tapped one to highlight it.
  const [activeFaqId, setActiveFaqId] = useState<string | null>(null);
  // Collapsible question sections — 'general' open by default so the list
  // shows useful content immediately without overwhelming the screen.
  const [openCats, setOpenCats] = useState<Set<string>>(new Set(['general']));
  const toggleCat = (id: string) =>
    setOpenCats((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  useEffect(() => {
    // Only the greeting so far: stay at the top instead of jumping past it.
    if (messages.length <= 1) return;
    const t = setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 120);
    return () => clearTimeout(t);
  }, [messages]);

  // Token-boundary keyword match. The old logic used naive `includes`, which
  // matched substrings across word boundaries — e.g. "مع‌كم" (with you) hit
  // the price FAQ's "كم" keyword, so "كيف أصبح فنياً معكم؟" returned the
  // wrong (pricing) answer. We now tokenize the message and require a token
  // to *equal or start with* the keyword (single words), or match the whole
  // phrase (multi-word keywords). The FAQ with the most hits wins.
  const matchFaq = (msg: string): { faq: Faq; score: number } | null => {
    const tokens = msg.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    let best: Faq | null = null;
    let bestScore = 0;
    for (const f of faqs) {
      let score = 0;
      for (const raw of f.keywords) {
        const k = raw.toLowerCase();
        const hit = k.includes(' ')
          ? msg.includes(k)
          : tokens.some((t) => t === k || (k.length >= 3 && t.startsWith(k)));
        if (hit) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best && bestScore > 0 ? { faq: best, score: bestScore } : null;
  };

  const { user } = useAuth();
  const [pendingImage, setPendingImage] = useState<{ uri: string; width?: number; height?: number } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  const handoffReply = () => ({
    text: isRTL
      ? 'بالتأكيد — يمكنني تحويلك إلى فريق الدعم للرد عليك مباشرة.'
      : 'Of course — I can connect you with our support team for direct help.',
    offerHandoff: true,
  });

  const noAnswerReply = () => ({
    text: isRTL
      ? 'لا تتوفر لدي إجابة عن هذا السؤال، ولا أريد أن أخمّن. تواصل مع فريق الدعم وسيجيبك مباشرة — أو أعد صياغة سؤالك واختر من الأقسام أعلاه.'
      : "I don't have an answer for that, and I won't guess. Please contact our support team — they'll answer you directly. You can also rephrase your question or pick one from the sections above.",
    offerHandoff: true,
  });

  /**
   * Where a typed message goes:
   *   - "talk to support" → hand off;
   *   - a clear app question (2+ FAQ keyword hits) → the built-in answer;
   *   - a device fault ("cracked screen", "won't charge") → the AI assistant;
   *   - any other FAQ hit → the built-in answer;
   *   - everything else → the AI assistant.
   * App answers stay local on purpose: the AI must never improvise a price,
   * policy or warranty term the customer will act on.
   */
  const routeMessage = (raw: string): { kind: 'local'; text: string; offerHandoff: boolean } | { kind: 'ai' } => {
    const msg = raw.toLowerCase().trim();
    if (HANDOFF_KEYWORDS.some((k) => msg.includes(k))) return { kind: 'local', ...handoffReply() };
    const hit = matchFaq(msg);
    if (hit && hit.score >= 2) {
      return { kind: 'local', text: isRTL ? hit.faq.a_ar : hit.faq.a_en, offerHandoff: false };
    }
    if (DEVICE_FAULT_HINTS.some((k) => msg.includes(k))) return { kind: 'ai' };
    if (hit) return { kind: 'local', text: isRTL ? hit.faq.a_ar : hit.faq.a_en, offerHandoff: false };
    return { kind: 'ai' };
  };

  const pushBot = (text: string, offerHandoff: boolean, extra: Partial<Message> = {}) => {
    setMessages((prev) => [
      ...prev,
      { id: `${Date.now()}-bot`, text, isBot: true, offerHandoff, timestamp: new Date(), ...extra },
    ]);
  };

  const loginNeeded = () =>
    pushBot(
      isRTL
        ? 'مساعد تشخيص الأعطال بالذكاء الاصطناعي متاح بعد تسجيل الدخول. سجّل دخولك ثم أرسل صورة جهازك أو صف المشكلة.'
        : 'The AI repair assistant is available after you sign in. Sign in, then send a photo of your device or describe the problem.',
      false,
      { loginCta: true },
    );

  /** Sends the AI part of the conversation (text history + this turn's photo). */
  const runAssistant = async (userMsgId: string, text: string, image: AssistantImage | null) => {
    const history: AssistantTurn[] = messages
      .filter((m) => m.ai)
      .map((m) => ({
        role: m.isBot ? ('assistant' as const) : ('user' as const),
        text: m.text || (isRTL ? '[صورة للجهاز أُرسلت سابقاً]' : '[Photo of the device sent earlier]'),
      }));
    const turn: AssistantTurn = { role: 'user' };
    if (text) turn.text = text;
    if (image) turn.images = [image];

    setAiBusy(true);
    const result = await askAssistant([...history, turn], isRTL ? 'ar' : 'en');
    setAiBusy(false);

    if (result.ok && 'reply' in result) {
      pushBot(result.reply, false, { ai: true });
      return;
    }
    // Failed turn: drop it from the AI history so the next request stays valid.
    setMessages((prev) => prev.map((m) => (m.id === userMsgId ? { ...m, ai: false } : m)));
    if (result.ok) {
      pushBot(
        isRTL
          ? 'لا أستطيع المساعدة في هذا الطلب. إن كانت لديك مشكلة في جهازك، صفها أو أرسل صورة لها.'
          : "I can't help with that request. If your device has a problem, describe it or send a photo.",
        false,
      );
      return;
    }
    switch (result.reason) {
      case 'unauthorized':
        loginNeeded();
        return;
      case 'daily_limit':
        pushBot(
          isRTL
            ? `وصلت للحد اليومي للمساعد الذكي (${result.limit ?? ''} رسالة). يمكنك المحاولة غداً، أو طلب فحص مجاني من فني الآن.`
            : `You've reached today's AI assistant limit (${result.limit ?? ''} messages). Try again tomorrow, or request a free inspection from a technician now.`,
          false,
          { ai: false },
        );
        return;
      case 'busy':
        pushBot(
          isRTL ? 'المساعد الذكي مشغول الآن، حاول مرة أخرى بعد قليل.' : 'The AI assistant is busy right now — please try again in a moment.',
          false,
        );
        return;
      case 'network':
        pushBot(
          isRTL ? 'تعذّر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.' : "Couldn't connect. Check your internet and try again.",
          false,
        );
        return;
      default:
        pushBot(
          isRTL
            ? 'المساعد الذكي غير متاح حالياً. يمكنك التحدث مع فريق الدعم أو طلب فحص مجاني من فني.'
            : 'The AI assistant is unavailable right now. You can talk to our support team or request a free technician inspection.',
          true,
        );
    }
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    const image = pendingImage;
    if ((!trimmed && !image) || aiBusy) return;

    const route = image ? ({ kind: 'ai' } as const) : routeMessage(trimmed);
    const toAi = route.kind === 'ai' && !!user;
    const userMsgId = `${Date.now()}-user`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, text: trimmed, isBot: false, imageUri: image?.uri, ai: toAi, timestamp: new Date() },
    ]);
    setInputText('');
    setPendingImage(null);

    if (route.kind === 'local') {
      setTimeout(() => pushBot(route.text, route.offerHandoff), 600);
      return;
    }
    if (!user) {
      // Signed-out: keep the old honest fallback, and point to sign-in for the AI.
      setTimeout(() => {
        const r = noAnswerReply();
        if (image) loginNeeded();
        else {
          pushBot(r.text, r.offerHandoff);
          loginNeeded();
        }
      }, 400);
      return;
    }

    let prepared: AssistantImage | null = null;
    if (image) {
      try {
        prepared = await prepareAssistantImage(image.uri, image.width, image.height);
      } catch {
        setMessages((prev) => prev.map((m) => (m.id === userMsgId ? { ...m, ai: false } : m)));
        pushBot(isRTL ? 'تعذّر تجهيز الصورة، جرّب صورة أخرى.' : "Couldn't process that photo — please try another one.", false);
        return;
      }
    }
    await runAssistant(userMsgId, trimmed, prepared);
  };

  const pickImage = async (source: 'camera' | 'library') => {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        isRTL ? 'الإذن مرفوض' : 'Permission denied',
        source === 'camera'
          ? isRTL ? 'يرجى السماح باستخدام الكاميرا' : 'Please allow camera access'
          : isRTL ? 'يرجى السماح بالوصول للمعرض' : 'Please allow gallery access',
      );
      return;
    }
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ quality: 1, allowsEditing: false })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            quality: 1,
            allowsEditing: false,
          });
    const asset = !res.canceled ? res.assets[0] : null;
    if (asset?.uri) setPendingImage({ uri: asset.uri, width: asset.width, height: asset.height });
  };

  const onAttachPress = () => {
    if (!user) {
      loginNeeded();
      return;
    }
    Alert.alert(isRTL ? 'أرسل صورة للجهاز' : 'Send a photo of the device', isRTL ? 'صوّر مكان العطل بوضوح.' : 'Show the damage clearly.', [
      { text: isRTL ? 'الكاميرا' : 'Camera', onPress: () => pickImage('camera') },
      { text: isRTL ? 'المعرض' : 'Gallery', onPress: () => pickImage('library') },
      { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
    ]);
  };

  const goToSupport = () => router.push('/support-chat');

  // Tapping a quick question highlights it and answers — and the list stays
  // open so the user can immediately tap another (FEAT-03).
  const handleQuickQuestion = (f: Faq) => {
    setActiveFaqId(f.id);
    // Answer directly from the tapped FAQ instead of round-tripping through
    // keyword matching — guarantees the right answer for the exact question.
    const question = isRTL ? f.q_ar : f.q_en;
    setMessages((prev) => [
      ...prev,
      { id: `${Date.now()}-user`, text: question, isBot: false, timestamp: new Date() },
    ]);
    setTimeout(() => pushBot(isRTL ? f.a_ar : f.a_en, false), 500);
  };

  // Single message bubble (+ optional "talk to support" action). Shared so the
  // greeting, the quick-questions panel and the live conversation can be laid
  // out in the right order (greeting → questions → answers at the bottom).
  const renderMessage = (m: Message) => (
    <View key={m.id} style={{ width: '100%' }}>
      <View style={[styles.bubble, m.isBot ? styles.botBubble : styles.userBubble]}>
        {m.imageUri ? (
          <Image
            source={{ uri: m.imageUri }}
            style={[styles.bubbleImage, !!m.text && { marginBottom: 8 }]}
            resizeMode="cover"
            accessibilityLabel={isRTL ? 'صورة الجهاز' : 'Device photo'}
          />
        ) : null}
        {m.text ? (
          <Text style={[styles.bubbleText, { color: m.isBot ? COLORS.text : '#fff' }]}>
            {m.text}
          </Text>
        ) : null}
        {m.isBot && m.ai ? (
          <Text style={styles.aiNote}>
            {isRTL
              ? 'تشخيص مبدئي بالذكاء الاصطناعي — للتأكد اطلب فحصاً مجانياً من فني.'
              : 'Preliminary AI diagnosis — request a free technician inspection to confirm.'}
          </Text>
        ) : null}
      </View>
      {m.isBot && m.ai && (
        <TouchableOpacity style={styles.handoffBtn} onPress={() => router.push('/request')} activeOpacity={0.85}>
          <MaterialCommunityIcons name="account-wrench" size={16} color="#fff" />
          <Text style={styles.handoffBtnText}>{isRTL ? 'اطلب فني الآن' : 'Request a technician'}</Text>
        </TouchableOpacity>
      )}
      {m.loginCta && (
        <TouchableOpacity style={styles.handoffBtn} onPress={() => router.push('/role-selection')} activeOpacity={0.85}>
          <Ionicons name="log-in-outline" size={16} color="#fff" />
          <Text style={styles.handoffBtnText}>{isRTL ? 'تسجيل الدخول' : 'Sign in'}</Text>
        </TouchableOpacity>
      )}
      {m.offerHandoff && (
        <TouchableOpacity style={styles.handoffBtn} onPress={goToSupport} activeOpacity={0.85}>
          <Ionicons name="headset" size={16} color="#fff" />
          <Text style={styles.handoffBtnText}>
            {isRTL ? 'التحدث مع فريق الدعم' : 'Talk to the support team'}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        // 'padding' on BOTH platforms: with SDK 54's always-on edge-to-edge,
        // Android's adjustResize no longer lifts the composer by itself, so
        // relying on it (behavior undefined) left the input covered by the
        // keyboard.
        behavior="padding"
      >
        {/* Header */}
        <ChatHeader
          title={isRTL ? 'مساعد Fixate' : 'Fixate Assistant'}
          subtitle={isRTL ? 'متصل الآن' : 'Online now'}
          onBack={() => safeBack('/contact')}
          avatar={
            <View style={[styles.headerAvatar, { backgroundColor: COLORS.primarySoft }]}>
              <MaterialCommunityIcons name="robot-happy-outline" size={22} color={COLORS.primary} />
            </View>
          }
        />

        {/* Messages */}
        <ScrollView
          ref={scrollViewRef}
          style={styles.messages}
          contentContainerStyle={{ padding: SPACING.md }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Greeting first. */}
          {messages.length > 0 && renderMessage(messages[0])}

          {/* Quick questions — grouped into collapsible sections. Tap a
              section header to expand it, then tap any question to get its
              answer instantly. The list stays open so you can ask several.
              It sits ABOVE the live conversation so a tapped question's answer
              is appended below it and scrollToEnd brings the answer into view
              (instead of the answer being hidden above this panel). */}
          <View style={styles.quickWrap}>
            <Text style={styles.quickHint}>
              {isRTL ? 'اختر سؤالاً من الأقسام:' : 'Pick a question by section:'}
            </Text>
            {FAQ_CATEGORIES.map((cat) => {
              const catFaqs = faqs.filter((f) => f.cat === cat.id);
              if (catFaqs.length === 0) return null;
              const open = openCats.has(cat.id);
              return (
                <View key={cat.id} style={styles.catBlock}>
                  <TouchableOpacity
                    style={styles.catHeader}
                    onPress={() => toggleCat(cat.id)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                  >
                    <View style={styles.catHeaderLeft}>
                      <MaterialCommunityIcons name={cat.icon as any} size={18} color={COLORS.primary} />
                      <Text style={styles.catTitle}>{isRTL ? cat.ar : cat.en}</Text>
                      <View style={styles.catCount}>
                        <Text style={styles.catCountText}>{catFaqs.length}</Text>
                      </View>
                    </View>
                    <Ionicons
                      name={open ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color={COLORS.textSecondary}
                    />
                  </TouchableOpacity>

                  {open &&
                    catFaqs.map((f) => {
                      const active = activeFaqId === f.id;
                      return (
                        <TouchableOpacity
                          key={f.id}
                          style={[
                            styles.quickChip,
                            active && { borderColor: COLORS.primary, backgroundColor: COLORS.primary + '14' },
                          ]}
                          onPress={() => handleQuickQuestion(f)}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                        >
                          <MaterialCommunityIcons
                            name={active ? 'message-question' : 'message-question-outline'}
                            size={16}
                            color={COLORS.primary}
                          />
                          <Text
                            style={[styles.quickChipText, active && { color: COLORS.primary, fontWeight: '700' }]}
                          >
                            {isRTL ? f.q_ar : f.q_en}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                </View>
              );
            })}
          </View>

          {/* Live conversation — questions you tap or type, and the bot's
              answers, appear here BELOW the quick-questions panel so each new
              answer lands at the bottom and scrolls into view. */}
          {messages.slice(1).map(renderMessage)}

          {aiBusy && (
            <View style={[styles.bubble, styles.botBubble, styles.typingBubble]}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <Text style={[styles.bubbleText, { color: COLORS.textSecondary }]}>
                {isRTL ? 'جاري تحليل المشكلة…' : 'Analysing the problem…'}
              </Text>
            </View>
          )}
        </ScrollView>

        {/* Photo waiting to be sent */}
        {pendingImage && (
          <View style={styles.pendingRow}>
            <Image source={{ uri: pendingImage.uri }} style={styles.pendingThumb} />
            <Text style={styles.pendingText} numberOfLines={2}>
              {isRTL ? 'أضف وصفاً للمشكلة (اختياري) ثم أرسل' : 'Add a short description (optional), then send'}
            </Text>
            <TouchableOpacity
              onPress={() => setPendingImage(null)}
              style={styles.pendingRemove}
              accessibilityRole="button"
              accessibilityLabel={isRTL ? 'إزالة الصورة' : 'Remove photo'}
            >
              <Ionicons name="close" size={18} color={COLORS.text} />
            </TouchableOpacity>
          </View>
        )}

        {/* Input */}
        <View style={styles.inputBar}>
          <TouchableOpacity
            style={styles.attachBtn}
            onPress={onAttachPress}
            disabled={aiBusy}
            accessibilityRole="button"
            accessibilityLabel={isRTL ? 'إرسال صورة للجهاز' : 'Send a photo of the device'}
          >
            <Ionicons name="camera-outline" size={22} color={COLORS.primary} />
          </TouchableOpacity>
          <TextInput
            style={styles.input}
            placeholder={isRTL ? 'اكتب سؤالك أو صف مشكلة جهازك…' : 'Ask a question or describe the problem…'}
            placeholderTextColor={COLORS.textSecondary}
            value={inputText}
            onChangeText={setInputText}
            multiline
            maxLength={500}
          />
          <TouchableOpacity accessibilityLabel={isRTL ? 'إرسال' : 'Send'}
            style={[styles.sendBtn, { opacity: (inputText.trim() || pendingImage) && !aiBusy ? 1 : 0.5 }]}
            onPress={() => sendMessage(inputText)}
            disabled={(!inputText.trim() && !pendingImage) || aiBusy}
          >
            <RTLIonicon name="send" size={18} color="#fff" />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (C: any, isRTL: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },
    headerAvatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
    messages: { flex: 1 },
    bubble: {
      maxWidth: '82%',
      padding: 12,
      borderRadius: 18,
      marginBottom: 8,
    },
    botBubble: {
      alignSelf: isRTL ? 'flex-end' : 'flex-start',
      backgroundColor: C.card,
      borderBottomLeftRadius: isRTL ? 16 : 4,
      borderBottomRightRadius: isRTL ? 4 : 16,
    },
    userBubble: {
      alignSelf: isRTL ? 'flex-start' : 'flex-end',
      backgroundColor: C.primary,
      borderBottomRightRadius: isRTL ? 16 : 4,
      borderBottomLeftRadius: isRTL ? 4 : 16,
    },
    bubbleText: { fontSize: 14, lineHeight: 21, textAlign: isRTL ? 'right' : 'left' },
    bubbleImage: { width: 200, height: 200, borderRadius: 12, backgroundColor: '#00000014' },
    aiNote: {
      marginTop: 8,
      fontSize: 11,
      lineHeight: 16,
      color: C.textSecondary,
      textAlign: isRTL ? 'right' : 'left',
    },
    typingBubble: { flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 },
    pendingRow: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: C.card,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: C.border,
    },
    pendingThumb: { width: 52, height: 52, borderRadius: 10 },
    pendingText: { flex: 1, fontSize: 12, color: C.textSecondary, textAlign: isRTL ? 'right' : 'left' },
    pendingRemove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
    attachBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: C.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    handoffBtn: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignSelf: isRTL ? 'flex-end' : 'flex-start',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.primary,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 999,
      marginBottom: 12,
    },
    handoffBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
    quickWrap: { marginTop: 8, gap: 8 },
    catBlock: { gap: 8 },
    catHeader: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: BORDER_RADIUS.md,
      paddingHorizontal: 12,
      paddingVertical: 11,
      marginTop: 4,
    },
    catHeaderLeft: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 8,
    },
    catTitle: { fontSize: 14, fontWeight: '700', color: C.text },
    catCount: {
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      paddingHorizontal: 6,
      backgroundColor: C.primary + '18',
      alignItems: 'center',
      justifyContent: 'center',
    },
    catCountText: { fontSize: 11, fontWeight: '700', color: C.primary },
    quickHint: {
      fontSize: 12,
      fontWeight: '700',
      color: C.textSecondary,
      textAlign: isRTL ? 'right' : 'left',
      marginBottom: 2,
    },
    quickChip: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    quickChipText: {
      flex: 1,
      fontSize: 13,
      fontWeight: '600',
      color: C.text,
      textAlign: isRTL ? 'right' : 'left',
    },
    inputBar: {
      // Send button always on the RIGHT (user preference), in both languages.
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    input: {
      flex: 1,
      maxHeight: 110,
      minHeight: 44,
      backgroundColor: C.background,
      borderRadius: BORDER_RADIUS.md,
      borderWidth: 1,
      borderColor: C.border,
      paddingHorizontal: 14,
      paddingTop: 11,
      paddingBottom: 11,
      fontSize: 14,
      color: C.text,
      textAlign: isRTL ? 'right' : 'left',
    },
    sendBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: C.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
