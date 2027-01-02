import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl,
  SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, View
} from 'react-native';
import * as SecureStore from 'expo-secure-store';

const API_BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:4100').replace(/\/$/, '');
const REFRESH_KEY = 'useme.native.refresh.v1';

function currencyMinorUnits(currency: string): number {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

function parseMoneyInputToMinorUnits(raw: string, currency: string): number {
  const value = raw.trim();
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value)) {
    throw new Error('Enter a non-negative amount using a dot for decimal places and no grouping separators.');
  }
  const precision = currencyMinorUnits(currency);
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > precision) throw new Error(currency + ' supports at most ' + precision + ' decimal places.');
  const scale = 10n ** BigInt(precision);
  const fractionMinor = precision ? BigInt((fraction + '0'.repeat(precision)).slice(0, precision) || '0') : 0n;
  const amount = BigInt(whole) * scale + fractionMinor;
  if (amount < 1n || amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Enter a positive amount within the supported limit.');
  return Number(amount);
}

const palette = {
  navy: '#142139', navySoft: '#21314E', purple: '#725CF4', purpleSoft: '#EEEAFE',
  canvas: '#F5F6FA', white: '#FFFFFF', ink: '#182238', muted: '#6F7890',
  line: '#E5E8F0', green: '#167A57', red: '#B42338', amber: '#A45E08'
};

type User = {
  id: string; email: string; displayName: string; activeRole: string; roles: string[];
  workerProfile?: { headline: string; bio: string; experienceYears: number; categoryIds?: string[] } | null;
};
type Category = {
  id: string; slug: string; name: string; description: string; icon: string;
  parentId: string | null; availabilityStatus: string; eligibilityNote: string;
};
type RegionalPreferences = {
  countryCode: string; locale: string; currency: string; timeZone: string;
  languageProfile: Record<string, string | null>;
};
type Booking = {
  id: string; title: string; description: string; status: string; urgency: string;
  categoryName: string; serviceAddress: string; createdAt: string;
  agreedAmountMinor?: number | null; agreedAmountPaise?: number | null; currency?: string; relation?: string;
  workerName?: string | null;
};
type Opportunity = {
  id: string; title: string; description: string; urgency: string;
  categoryName: string; offerCount: number; currency: string;
};
type Tokens = { accessToken: string; refreshToken: string; tokenType: 'Bearer'; accessExpiresAt: string; refreshExpiresAt: string };
type ConversationMessage = {
  id: string; conversationId: string; senderUserId: string; senderName: string; body: string; createdAt: string;
};
type AppNotification = {
  id: string; templateKey: string; payload: Record<string, unknown>; status: string; createdAt: string;
  deliveredAt: string | null; readAt: string | null;
};

let accessToken: string | null = null;
let refreshFlight: Promise<boolean> | null = null;

async function performNativeRefresh(): Promise<boolean> {
  const stored = await SecureStore.getItemAsync(REFRESH_KEY).catch(() => null);
  if (!stored) { accessToken = null; return false; }
  try {
    const response = await fetch(API_BASE_URL + '/api/auth/native/refresh', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-USEME-Client': 'mobile' },
      body: JSON.stringify({ refreshToken: stored })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.tokens?.accessToken || !data.tokens?.refreshToken) {
      accessToken = null;
      await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => undefined);
      return false;
    }
    const tokens = data.tokens as Tokens;
    accessToken = tokens.accessToken;
    await SecureStore.setItemAsync(REFRESH_KEY, tokens.refreshToken);
    return true;
  } catch {
    return false;
  }
}

function refreshNativeSession(): Promise<boolean> {
  if (!refreshFlight) {
    refreshFlight = performNativeRefresh().finally(() => { refreshFlight = null; });
  }
  return refreshFlight;
}

async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; anonymous?: boolean } = {},
  retryAuth = true
): Promise<T> {
  const headers: Record<string, string> = { 'X-USEME-Client': 'mobile' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (!options.anonymous && accessToken) headers.Authorization = 'Bearer ' + accessToken;
  const response = await fetch(API_BASE_URL + path, {
    method: options.method || 'GET', headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && retryAuth && !options.anonymous) {
    if (await refreshNativeSession()) return apiRequest<T>(path, options, false);
  }
  if (!response.ok) {
    const serverMessage = Array.isArray(data.message) ? data.message.join(' ') : data.message;
    throw new Error(data.error || serverMessage || 'The request could not be completed.');
  }
  return data as T;
}

async function saveNativeSession(tokens: Tokens) {
  accessToken = tokens.accessToken;
  await SecureStore.setItemAsync(REFRESH_KEY, tokens.refreshToken);
}

function Field(props: {
  label: string; value: string; onChangeText: (value: string) => void;
  placeholder?: string; secureTextEntry?: boolean; keyboardType?: 'default' | 'email-address' | 'numeric' | 'decimal-pad';
  multiline?: boolean; autoCapitalize?: 'none' | 'sentences' | 'words';
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{props.label}</Text>
      <TextInput
        value={props.value} onChangeText={props.onChangeText}
        placeholder={props.placeholder} placeholderTextColor="#9299AA"
        secureTextEntry={props.secureTextEntry} keyboardType={props.keyboardType || 'default'}
        multiline={props.multiline} autoCapitalize={props.autoCapitalize || 'sentences'}
        autoCorrect={!props.secureTextEntry}
        style={[styles.input, props.multiline && styles.multilineInput]}
      />
    </View>
  );
}

function ActionButton(props: { title: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button" onPress={props.onPress} disabled={props.disabled}
      style={({ pressed }) => [
        styles.actionButton,
        props.secondary && styles.secondaryButton,
        props.disabled && styles.disabledButton,
        pressed && !props.disabled && styles.pressedButton
      ]}
    >
      <Text style={[styles.actionButtonText, props.secondary && styles.secondaryButtonText]}>{props.title}</Text>
    </Pressable>
  );
}

function StatusPill({ value }: { value: string }) {
  const label = String(value || 'UNKNOWN').replaceAll('_', ' ').toLowerCase();
  const color = value === 'COMPLETED' || value === 'CONFIRMED' ? palette.green :
    value === 'CANCELLED' || value === 'DISPUTED' ? palette.red : palette.purple;
  return <Text style={[styles.statusPill, { color, backgroundColor: color + '14' }]}>{label}</Text>;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [activeTab, setActiveTab] = useState<'discover' | 'activity' | 'earn' | 'settings'>('discover');
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authRole, setAuthRole] = useState<'customer' | 'worker'>('customer');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [bookingTitle, setBookingTitle] = useState('');
  const [bookingDescription, setBookingDescription] = useState('');
  const [bookingAddress, setBookingAddress] = useState('');
  const [workerCategoryIds, setWorkerCategoryIds] = useState<string[]>([]);
  const [quoteFor, setQuoteFor] = useState<Opportunity | null>(null);
  const [quoteAmount, setQuoteAmount] = useState('');
  const [quoteNote, setQuoteNote] = useState('');
  const [regionalPreferences, setRegionalPreferences] = useState<RegionalPreferences | null>(null);
  const [localeDraft, setLocaleDraft] = useState('en-IN');
  const [currencyDraft, setCurrencyDraft] = useState('INR');
  const [languageDraft, setLanguageDraft] = useState('en');
  const [conversationBooking, setConversationBooking] = useState<Booking | null>(null);
  const [conversationMessages, setConversationMessages] = useState<ConversationMessage[]>([]);
  const [messageDraft, setMessageDraft] = useState('');
  const [messageBusy, setMessageBusy] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsBusy, setNotificationsBusy] = useState(false);

  const bookableCategories = useMemo(
    () => categories.filter((item) => item.parentId && item.availabilityStatus === 'AVAILABLE'),
    [categories]
  );

  async function loadWorkspace(account: User) {
    const [categoryData, bookingData, preferenceData] = await Promise.all([
      apiRequest<{ categories: Category[] }>('/api/marketplace/categories'),
      apiRequest<{ bookings: Booking[] }>('/api/bookings'),
      apiRequest<{ preferences: RegionalPreferences }>('/api/me/preferences')
    ]);
    setCategories(categoryData.categories);
    setBookings(bookingData.bookings);
    setRegionalPreferences(preferenceData.preferences);
    setLocaleDraft(preferenceData.preferences.locale);
    setCurrencyDraft(preferenceData.preferences.currency);
    setLanguageDraft(preferenceData.preferences.languageProfile.display || 'en');
    const preferred = account.workerProfile?.categoryIds || [];
    setWorkerCategoryIds(preferred);
    if (!selectedCategory && categoryData.categories.length) {
      const first = categoryData.categories.find((item) => item.parentId && item.availabilityStatus === 'AVAILABLE');
      if (first) setSelectedCategory(first.id);
    }
    if (account.roles.includes('worker')) {
      const workerData = await apiRequest<{ opportunities: Opportunity[] }>('/api/worker/opportunities');
      setOpportunities(workerData.opportunities);
    } else {
      setOpportunities([]);
    }
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (await refreshNativeSession()) {
          const me = await apiRequest<{ user: User }>('/api/me');
          if (!alive) return;
          setUser(me.user);
          await loadWorkspace(me.user);
        }
      } catch (cause) {
        if (alive) setError(cause instanceof Error ? cause.message : 'Could not restore the session.');
      } finally {
        if (alive) setBooting(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  async function signInOrRegister() {
    setBusy(true); setError('');
    try {
      const path = authMode === 'login' ? '/api/auth/native/login' : '/api/auth/native/register';
      const body = authMode === 'login'
        ? { email: email.trim(), password }
        : {
            email: email.trim(), password, displayName: displayName.trim(), role: authRole,
            termsAccepted: policyAccepted, privacyAccepted: policyAccepted,
            communityGuidelinesAccepted: policyAccepted
          };
      const result = await apiRequest<{ user: User; tokens: Tokens }>(path, { method: 'POST', body, anonymous: true });
      await saveNativeSession(result.tokens);
      setUser(result.user);
      await loadWorkspace(result.user);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign-in failed.');
    } finally { setBusy(false); }
  }

  async function reload() {
    if (!user) return;
    setRefreshing(true); setError('');
    try { await loadWorkspace(user); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Refresh failed.'); }
    finally { setRefreshing(false); }
  }

  async function saveRegionalPreferences() {
    setBusy(true); setError('');
    try {
      const result = await apiRequest<{ preferences: RegionalPreferences }>('/api/me/preferences', {
        method: 'PATCH',
        body: {
          locale: localeDraft.trim(),
          currency: currencyDraft.trim().toUpperCase(),
          languageProfile: { display: languageDraft.trim() }
        }
      });
      setRegionalPreferences(result.preferences);
      setLocaleDraft(result.preferences.locale);
      setCurrencyDraft(result.preferences.currency);
      setLanguageDraft(result.preferences.languageProfile.display || 'en');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save regional preferences.');
    } finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true); setError('');
    try {
      if (accessToken) await apiRequest('/api/auth/native/logout', { method: 'POST' });
    } catch { /* Local credential removal still protects this device after a network failure. */ }
    accessToken = null;
    await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => undefined);
    setUser(null); setBookings([]); setOpportunities([]); setQuoteFor(null);
    setBusy(false);
  }

  async function createBooking() {
    if (!selectedCategory || bookingTitle.trim().length < 5 || bookingAddress.trim().length < 5) {
      setError('Choose a service and enter a short title and service location.');
      return;
    }
    setBusy(true); setError('');
    try {
      await apiRequest('/api/bookings', {
        method: 'POST',
        body: {
          categoryId: selectedCategory, title: bookingTitle.trim(),
          description: bookingDescription.trim(), serviceAddress: bookingAddress.trim(), urgency: 'NORMAL'
        }
      });
      setBookingTitle(''); setBookingDescription('');
      await reload();
      setActiveTab('activity');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not submit the request.');
    } finally { setBusy(false); }
  }

  async function activateWorkerMode() {
    setBusy(true); setError('');
    try {
      let next: User;
      if (!user?.roles.includes('worker')) {
        const added = await apiRequest<{ user: User }>('/api/me/roles', {
          method: 'POST', body: { role: 'worker' }
        });
        next = added.user;
      } else {
        const changed = await apiRequest<{ user: User }>('/api/me/active-role', {
          method: 'POST', body: { role: 'worker' }
        });
        next = changed.user;
      }
      setUser(next);
      await loadWorkspace(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not activate worker mode.');
    } finally { setBusy(false); }
  }

  async function saveWorkerSkills() {
    if (!user) return;
    setBusy(true); setError('');
    try {
      const result = await apiRequest<{ profile: NonNullable<User['workerProfile']> }>('/api/worker/profile', {
        method: 'PUT',
        body: {
          headline: user.workerProfile?.headline || 'Independent service professional',
          bio: user.workerProfile?.bio || '',
          experienceYears: user.workerProfile?.experienceYears || 0,
          categoryIds: workerCategoryIds
        }
      });
      const next = { ...user, workerProfile: { ...result.profile, categoryIds: workerCategoryIds } };
      setUser(next);
      await loadWorkspace(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your skills.');
    } finally { setBusy(false); }
  }

  async function sendQuote() {
    if (!quoteFor || !quoteAmount.trim()) return;
    const currency = quoteFor.currency || 'INR';
    let amountMinor: number;
    try {
      amountMinor = parseMoneyInputToMinorUnits(quoteAmount, currency);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Enter a valid quotation amount.');
      return;
    }
    setBusy(true); setError('');
    try {
      await apiRequest('/api/bookings/' + quoteFor.id + '/offers', {
        method: 'POST',
        body: {
          currency,
          lineItems: [{ itemType: 'LABOUR', description: quoteNote.trim() || 'Service quotation', amountMinor, currency }],
          message: quoteNote.trim()
        }
      });
      setQuoteFor(null); setQuoteAmount(''); setQuoteNote('');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not submit the quotation.');
    } finally { setBusy(false); }
  }

  async function openConversation(booking: Booking) {
    setConversationBooking(booking);
    setConversationMessages([]);
    setMessageDraft('');
    setMessageBusy(true);
    setError('');
    try {
      await apiRequest<{ conversation: { id: string; bookingId: string } }>(
        '/api/bookings/' + booking.id + '/conversation'
      );
      const result = await apiRequest<{ messages: ConversationMessage[] }>(
        '/api/bookings/' + booking.id + '/conversation/messages?limit=50'
      );
      setConversationMessages(result.messages);
      await apiRequest('/api/bookings/' + booking.id + '/conversation/read', { method: 'PATCH' });
    } catch (cause) {
      setConversationBooking(null);
      setError(cause instanceof Error ? cause.message : 'Could not open this booking conversation.');
    } finally {
      setMessageBusy(false);
    }
  }

  async function refreshConversation() {
    if (!conversationBooking) return;
    setMessageBusy(true);
    try {
      const result = await apiRequest<{ messages: ConversationMessage[] }>(
        '/api/bookings/' + conversationBooking.id + '/conversation/messages?limit=50'
      );
      setConversationMessages(result.messages);
      await apiRequest('/api/bookings/' + conversationBooking.id + '/conversation/read', { method: 'PATCH' });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not refresh messages.');
    } finally {
      setMessageBusy(false);
    }
  }

  async function sendConversationMessage() {
    if (!conversationBooking || !messageDraft.trim() || messageBusy) return;
    const body = messageDraft.trim();
    if (body.length > 4000) {
      setError('Messages must be 4,000 characters or fewer.');
      return;
    }
    setMessageBusy(true);
    setError('');
    try {
      const dedupeKey = 'mobile:' + Date.now() + ':' + Math.random().toString(36).slice(2, 12);
      const result = await apiRequest<{ message: ConversationMessage }>(
        '/api/bookings/' + conversationBooking.id + '/conversation/messages',
        { method: 'POST', body: { body, dedupeKey } }
      );
      setConversationMessages((current) => current.some((item) => item.id === result.message.id)
        ? current : [...current, result.message]);
      setMessageDraft('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send your message.');
    } finally {
      setMessageBusy(false);
    }
  }

  async function loadNotifications() {
    setNotificationsBusy(true);
    setError('');
    try {
      const [inbox, count] = await Promise.all([
        apiRequest<{ notifications: AppNotification[] }>('/api/notifications?limit=50'),
        apiRequest<{ unreadCount: number }>('/api/notifications/unread-count')
      ]);
      setNotifications(inbox.notifications);
      setUnreadCount(count.unreadCount);
      setNotificationsOpen(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load notifications.');
    } finally {
      setNotificationsBusy(false);
    }
  }

  async function markNotificationRead(notification: AppNotification) {
    if (notification.readAt) return;
    try {
      const result = await apiRequest<{ changed: boolean; notification: AppNotification }>(
        '/api/notifications/' + notification.id + '/read', { method: 'PATCH' }
      );
      setNotifications((current) => current.map((item) => item.id === notification.id ? result.notification : item));
      if (result.changed) setUnreadCount((current) => Math.max(0, current - 1));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not mark notification as read.');
    }
  }

  if (booting) {
    return <SafeAreaView style={styles.boot}><StatusBar barStyle="light-content" /><ActivityIndicator size="large" color={palette.purple} /><Text style={styles.bootText}>Preparing your USEME workspace…</Text></SafeAreaView>;
  }

  if (!user) {
    return (
      <SafeAreaView style={styles.safe}>
        <StatusBar barStyle="light-content" />
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.authPage} keyboardShouldPersistTaps="handled">
            <View style={styles.authBrand}>
              <View style={styles.brandMark}><Text style={styles.brandMarkText}>u<Text style={styles.brandDot}>·</Text></Text></View>
              <Text style={styles.brandName}>useme.</Text>
              <Text style={styles.brandTag}>YOUR NEED. THEIR SKILLS. ONE CONNECTION.</Text>
              <Text style={styles.authHeadline}>A world of skills.{'\n'}Responsibility in every connection.</Text>
            </View>
            <View style={styles.authCard}>
              <Text style={styles.cardTitle}>{authMode === 'login' ? 'Welcome back' : 'Create your account'}</Text>
              <Text style={styles.muted}>{authMode === 'login' ? 'Sign in to find services or manage your work.' : 'One account. Switch between customer and worker.'}</Text>
              {authMode === 'register' && <Field label="Your name" value={displayName} onChangeText={setDisplayName} placeholder="Full name" />}
              <Field label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
              <Field label="Password" value={password} onChangeText={setPassword} placeholder="At least 10 characters" secureTextEntry />
              {authMode === 'register' && (
                <>
                  <Text style={styles.fieldLabel}>Start with</Text>
                  <View style={styles.choiceRow}>
                    <Pressable onPress={() => setAuthRole('customer')} style={[styles.choice, authRole === 'customer' && styles.choiceSelected]}><Text style={[styles.choiceText, authRole === 'customer' && styles.choiceTextSelected]}>Customer</Text></Pressable>
                    <Pressable onPress={() => setAuthRole('worker')} style={[styles.choice, authRole === 'worker' && styles.choiceSelected]}><Text style={[styles.choiceText, authRole === 'worker' && styles.choiceTextSelected]}>Worker</Text></Pressable>
                  </View>
                  <Pressable onPress={() => setPolicyAccepted(!policyAccepted)} style={styles.consentRow}>
                    <View style={[styles.checkBox, policyAccepted && styles.checkBoxOn]}>{policyAccepted && <Text style={styles.checkMark}>✓</Text>}</View>
                    <Text style={styles.consentText}>I accept the USEME Terms, Privacy Notice and Community Guidelines.</Text>
                  </Pressable>
                </>
              )}
              {!!error && <Text style={styles.errorText}>{error}</Text>}
              <ActionButton title={busy ? 'Please wait…' : authMode === 'login' ? 'Sign in securely' : 'Create account'} onPress={signInOrRegister} disabled={busy || (authMode === 'register' && !policyAccepted)} />
              <Pressable onPress={() => { setAuthMode(authMode === 'login' ? 'register' : 'login'); setError(''); }} style={styles.switchAuth}>
                <Text style={styles.muted}>{authMode === 'login' ? 'New to USEME? ' : 'Already have an account? '}<Text style={styles.linkText}>{authMode === 'login' ? 'Create an account' : 'Sign in'}</Text></Text>
              </Pressable>
            </View>
            <Text style={styles.footnote}>Secure sign-in uses short-lived access credentials and device refresh-token rotation.</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  const selected = bookableCategories.find((item) => item.id === selectedCategory);
  const activeTitle = activeTab === 'discover' ? 'Find the right help' : activeTab === 'activity' ? 'Your activity' : activeTab === 'earn' ? 'Earn with USEME' : 'Language & region';

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.headerBrand}><View style={styles.headerMark}><Text style={styles.headerMarkText}>u<Text style={styles.brandDot}>·</Text></Text></View><Text style={styles.headerWord}>useme.</Text></View>
          <Pressable accessibilityRole="button" onPress={signOut} style={styles.signOut}><Text style={styles.signOutText}>Sign out</Text></Pressable>
        </View>
        <Text style={styles.headerGreeting}>Hello, {user.displayName.split(' ')[0]}</Text>
        <Text style={styles.headerSub}>Your Need. Their Skills. Our Responsibility.</Text>
      </View>
      <ScrollView
        style={styles.content} contentContainerStyle={styles.contentPad}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={palette.purple} />}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.sectionHeading}>
          <View><Text style={styles.eyebrow}>{activeTab.toUpperCase()}</Text><Text style={styles.pageTitle}>{activeTitle}</Text></View>
          <View style={styles.rolePill}><Text style={styles.rolePillText}>{user.activeRole}</Text></View>
        </View>
        {!!error && <Text style={styles.errorBanner}>{error}</Text>}

        {activeTab === 'discover' && (
          <>
            <View style={styles.introCard}>
              <Text style={styles.introTitle}>What do you need done?</Text>
              <Text style={styles.introBody}>Describe the job, compare quotations and choose a provider before work begins.</Text>
            </View>
            <Text style={styles.blockHeading}>Available services</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
              {bookableCategories.map((category) => (
                <Pressable key={category.id} onPress={() => setSelectedCategory(category.id)} style={[styles.categoryChip, selectedCategory === category.id && styles.categoryChipSelected]}>
                  <Text style={[styles.categoryChipText, selectedCategory === category.id && styles.categoryChipTextSelected]}>{category.icon}  {category.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Post a service request</Text>
              <Text style={styles.muted}>{selected ? selected.name : 'Choose an available service above.'}</Text>
              <Field label="What needs doing?" value={bookingTitle} onChangeText={setBookingTitle} placeholder="For example: kitchen tap is leaking" />
              <Field label="More details (optional)" value={bookingDescription} onChangeText={setBookingDescription} placeholder="Explain the issue, timing or requirements" multiline />
              <Field label="Service location" value={bookingAddress} onChangeText={setBookingAddress} placeholder="Area, city and landmark" />
              <Text style={styles.disclosure}>No payment is taken when you post a request. Agree the final price with your chosen provider before work starts.</Text>
              <ActionButton title={busy ? 'Submitting…' : 'Send service request'} onPress={createBooking} disabled={busy || !selected} />
            </View>
          </>
        )}

        {activeTab === 'activity' && (
          <>
            <View style={styles.activityActions}>
              <ActionButton
                title={notificationsBusy ? 'Loading…' : notificationsOpen ? 'Hide notifications' : 'Notifications' + (unreadCount ? ' (' + unreadCount + ')' : '')}
                onPress={() => notificationsOpen ? setNotificationsOpen(false) : loadNotifications()}
                secondary
                disabled={notificationsBusy}
              />
            </View>
            {notificationsOpen && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Notifications</Text>
                {notifications.length === 0 ? <Text style={styles.muted}>You have no notifications yet.</Text> :
                  notifications.map((notification) => (
                    <View key={notification.id} style={styles.notificationRow}>
                      <View style={styles.notificationCopy}>
                        <Text style={styles.notificationTitle}>{notification.templateKey.replaceAll('_', ' ').toLowerCase()}</Text>
                        <Text style={styles.detailLine}>{new Date(notification.createdAt).toLocaleString()}</Text>
                      </View>
                      {notification.readAt ? <Text style={styles.readLabel}>Read</Text> :
                        <Pressable accessibilityRole="button" onPress={() => markNotificationRead(notification)} style={styles.readAction}>
                          <Text style={styles.readActionText}>Mark read</Text>
                        </Pressable>}
                    </View>
                  ))
                }
              </View>
            )}
            <Text style={styles.blockHeading}>Bookings and requests</Text>
            {bookings.length === 0 ? <View style={styles.emptyCard}><Text style={styles.emptyTitle}>Nothing here yet</Text><Text style={styles.muted}>Your service requests and assigned work will appear here.</Text></View> :
              bookings.map((booking) => (
                <View key={booking.id} style={styles.card}>
                  <View style={styles.cardTopline}><Text style={styles.cardKicker}>{booking.categoryName || 'USEME service'}</Text><StatusPill value={booking.status} /></View>
                  <Text style={styles.itemTitle}>{booking.title}</Text>
                  {!!booking.description && <Text style={styles.muted}>{booking.description}</Text>}
                  <Text style={styles.detailLine}>Location: {booking.serviceAddress || 'Shared after assignment'}</Text>
                  <Text style={styles.detailLine}>Role: {(booking.relation || user.activeRole).toLowerCase()}</Text>
                  {!!booking.workerName && booking.relation !== 'QUOTED' && (
                    <ActionButton title="Open private messages" onPress={() => openConversation(booking)} disabled={messageBusy} />
                  )}
                </View>
              ))
            }
            {conversationBooking && (
              <View style={styles.card}>
                <View style={styles.cardTopline}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>Private booking conversation</Text>
                    <Text style={styles.muted}>{conversationBooking.title}</Text>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => { setConversationBooking(null); setConversationMessages([]); setMessageDraft(''); }} style={styles.closeConversation}>
                    <Text style={styles.closeConversationText}>Close</Text>
                  </Pressable>
                </View>
                <View style={styles.messageList}>
                  {messageBusy && conversationMessages.length === 0 ? <ActivityIndicator color={palette.purple} /> :
                    conversationMessages.length === 0 ? <Text style={styles.muted}>No messages yet. Start the conversation with the assigned participant.</Text> :
                      conversationMessages.map((message) => {
                        const own = message.senderUserId === user.id;
                        return (
                          <View key={message.id} style={[styles.messageBubble, own ? styles.messageOwn : styles.messageOther]}>
                            <Text style={styles.messageSender}>{own ? 'You' : message.senderName}</Text>
                            <Text style={styles.messageBody}>{message.body}</Text>
                            <Text style={styles.messageTime}>{new Date(message.createdAt).toLocaleString()}</Text>
                          </View>
                        );
                      })
                  }
                </View>
                <ActionButton title={messageBusy ? 'Refreshing…' : 'Refresh messages'} onPress={refreshConversation} secondary disabled={messageBusy} />
                <Field label="Message" value={messageDraft} onChangeText={setMessageDraft} placeholder="Write a message to the assigned participant…" multiline />
                <ActionButton title={messageBusy ? 'Sending…' : 'Send message'} onPress={sendConversationMessage} disabled={messageBusy || !messageDraft.trim() || messageDraft.length > 4000} />
                <Text style={styles.disclosure}>Only the customer and assigned worker can access this booking conversation. Do not send passwords, payment credentials or identity documents.</Text>
              </View>
            )}
          </>
        )}

        {activeTab === 'settings' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Your regional preferences</Text>
            <Text style={styles.muted}>Choose a locale, ISO currency and display-language tag. Valid BCP 47 tags and supported ISO currency codes are checked by the API.</Text>
            <Field label="Number and date locale (BCP 47)" value={localeDraft} onChangeText={setLocaleDraft} placeholder="en-IN" autoCapitalize="none" />
            <Field label="Preferred currency (ISO 4217)" value={currencyDraft} onChangeText={setCurrencyDraft} placeholder="INR" autoCapitalize="none" />
            <Field label="Display language (BCP 47)" value={languageDraft} onChangeText={setLanguageDraft} placeholder="te-IN" autoCapitalize="none" />
            <Text style={styles.disclosure}>Your selected currency is copied to new bookings and quotes use that booking currency's ISO minor-unit precision. Existing bookings never change currency when preferences change. This is not a live FX conversion or payment-provider integration. Native screen translations are incomplete and fall back to English.</Text>
            <ActionButton title={busy ? 'Saving…' : 'Save preferences'} onPress={saveRegionalPreferences} disabled={busy} />
            {!!regionalPreferences && <Text style={styles.detailLine}>Current market: {regionalPreferences.countryCode} · Time zone: {regionalPreferences.timeZone}</Text>}
          </View>
        )}

        {activeTab === 'earn' && (
          <>
            {!user.roles.includes('worker') ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Turn your skills into opportunities</Text>
                <Text style={styles.muted}>Add worker capability to the same account. You can still switch back to customer mode at any time.</Text>
                <ActionButton title="Activate worker mode" onPress={activateWorkerMode} disabled={busy} />
              </View>
            ) : (
              <>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Your services</Text>
                  <Text style={styles.muted}>Select the services you can confidently provide. Regulated work stays gated until required credentials are reviewed.</Text>
                  <View style={styles.skillList}>
                    {bookableCategories.map((category) => {
                      const checked = workerCategoryIds.includes(category.id);
                      return (
                        <Pressable key={category.id} onPress={() => setWorkerCategoryIds((current) => checked ? current.filter((id) => id !== category.id) : [...current, category.id])} style={styles.skillChoice}>
                          <View style={[styles.checkBox, checked && styles.checkBoxOn]}>{checked && <Text style={styles.checkMark}>✓</Text>}</View>
                          <Text style={styles.skillName}>{category.name}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <ActionButton title={busy ? 'Saving…' : 'Save my services'} onPress={saveWorkerSkills} disabled={busy} />
                  <ActionButton title="Switch to customer mode" onPress={async () => {
                    setBusy(true);
                    try {
                      const result = await apiRequest<{ user: User }>('/api/me/active-role', { method: 'POST', body: { role: 'customer' } });
                      setUser(result.user);
                    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not switch roles.'); }
                    finally { setBusy(false); }
                  }} secondary disabled={busy} />
                </View>
                <Text style={styles.blockHeading}>Matching opportunities</Text>
                {opportunities.length === 0 ? <View style={styles.emptyCard}><Text style={styles.emptyTitle}>No matching requests right now</Text><Text style={styles.muted}>New opportunities appear here when customers post a request in one of your selected services.</Text></View> :
                  opportunities.map((item) => (
                    <View key={item.id} style={styles.card}>
                      <View style={styles.cardTopline}><Text style={styles.cardKicker}>{item.categoryName}</Text><StatusPill value={item.urgency} /></View>
                      <Text style={styles.itemTitle}>{item.title}</Text>
                      <Text style={styles.muted}>{item.description}</Text>
                      <Text style={styles.detailLine}>{item.offerCount} quotation(s) already received</Text>
                      <ActionButton title="Prepare a quotation" onPress={() => { setQuoteFor(item); setQuoteAmount(''); setQuoteNote(''); }} />
                    </View>
                  ))
                }
                {quoteFor && (
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>Quote: {quoteFor.title}</Text>
                    <Field label={"Your amount (" + (quoteFor.currency || "INR") + ")"} value={quoteAmount} onChangeText={setQuoteAmount} placeholder="e.g. 850.00" keyboardType="decimal-pad" />
                    <Field label="Quotation details" value={quoteNote} onChangeText={setQuoteNote} placeholder="Describe what the price includes" multiline />
                    <Text style={styles.disclosure}>Only quote for work you can perform safely. Any extra work or charge requires customer approval.</Text>
                    <ActionButton title={busy ? 'Sending…' : 'Submit quotation'} onPress={sendQuote} disabled={busy} />
                    <ActionButton title="Cancel" onPress={() => setQuoteFor(null)} secondary disabled={busy} />
                  </View>
                )}
              </>
            )}
          </>
        )}
        <Text style={styles.bottomNote}>USEME keeps prices, service scope and provider decisions visible. Identity, licences and regulated credentials are displayed only after evidence-based review.</Text>
      </ScrollView>
      <View style={styles.tabBar}>
        {([
          ['discover', 'Discover', '⌕'],
          ['activity', 'Activity', '▤'],
          ['earn', 'Earn', '↗'],
          ['settings', 'Settings', '⚙']
        ] as const).map(([key, label, icon]) => (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: activeTab === key }} onPress={() => { setActiveTab(key); setError(''); }} style={styles.tabItem}>
            <Text style={[styles.tabIcon, activeTab === key && styles.tabActive]}>{icon}</Text>
            <Text style={[styles.tabLabel, activeTab === key && styles.tabActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.canvas },
  fill: { flex: 1 },
  boot: { flex: 1, backgroundColor: palette.navy, alignItems: 'center', justifyContent: 'center' },
  bootText: { color: '#CFD6E4', marginTop: 16, fontSize: 14 },
  authPage: { flexGrow: 1, backgroundColor: palette.navy, padding: 22, paddingTop: 42, paddingBottom: 36 },
  authBrand: { paddingHorizontal: 5, paddingBottom: 30 },
  brandMark: { width: 54, height: 54, borderRadius: 18, backgroundColor: palette.purple, alignItems: 'center', justifyContent: 'center' },
  brandMarkText: { color: palette.white, fontSize: 35, fontWeight: '900' },
  brandDot: { color: '#D9D3FF' },
  brandName: { color: palette.white, fontSize: 30, fontWeight: '900', marginTop: 14, letterSpacing: -1 },
  brandTag: { color: '#AEB8CB', fontSize: 9, letterSpacing: 1.4, marginTop: 6, fontWeight: '700' },
  authHeadline: { color: palette.white, fontSize: 28, lineHeight: 34, fontWeight: '800', marginTop: 24 },
  authCard: { backgroundColor: palette.white, borderRadius: 24, padding: 20 },
  cardTitle: { color: palette.ink, fontSize: 19, fontWeight: '800' },
  muted: { color: palette.muted, fontSize: 13, lineHeight: 19, marginTop: 5 },
  fieldWrap: { marginTop: 17 },
  fieldLabel: { color: palette.ink, fontWeight: '700', fontSize: 12, marginBottom: 8 },
  input: { minHeight: 48, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, color: palette.ink, backgroundColor: '#FCFCFE', fontSize: 14 },
  multilineInput: { minHeight: 86, textAlignVertical: 'top' },
  choiceRow: { flexDirection: 'row', gap: 9, marginTop: 9 },
  choice: { paddingHorizontal: 15, paddingVertical: 11, borderRadius: 11, borderWidth: 1, borderColor: palette.line },
  choiceSelected: { borderColor: palette.purple, backgroundColor: palette.purpleSoft },
  choiceText: { color: palette.muted, fontWeight: '700', fontSize: 13 },
  choiceTextSelected: { color: palette.purple },
  consentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  consentText: { flex: 1, fontSize: 12, color: palette.muted, lineHeight: 17 },
  checkBox: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: '#B9C0CF', alignItems: 'center', justifyContent: 'center' },
  checkBoxOn: { borderColor: palette.purple, backgroundColor: palette.purple },
  checkMark: { color: palette.white, fontSize: 13, fontWeight: '900' },
  actionButton: { minHeight: 48, borderRadius: 13, backgroundColor: palette.purple, alignItems: 'center', justifyContent: 'center', marginTop: 16, paddingHorizontal: 16 },
  actionButtonText: { color: palette.white, fontWeight: '800', fontSize: 14 },
  secondaryButton: { backgroundColor: palette.white, borderWidth: 1, borderColor: palette.line },
  secondaryButtonText: { color: palette.ink },
  disabledButton: { opacity: 0.48 },
  pressedButton: { opacity: 0.82 },
  switchAuth: { alignItems: 'center', marginTop: 18, paddingVertical: 4 },
  linkText: { color: palette.purple, fontWeight: '800' },
  footnote: { color: '#AEB8CB', fontSize: 11, textAlign: 'center', lineHeight: 17, marginTop: 18 },
  errorText: { color: palette.red, marginTop: 13, fontSize: 12, lineHeight: 17 },
  header: { backgroundColor: palette.navy, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 21 },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerBrand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerMark: { width: 29, height: 29, borderRadius: 10, backgroundColor: palette.purple, alignItems: 'center', justifyContent: 'center' },
  headerMarkText: { color: palette.white, fontSize: 20, fontWeight: '900' },
  headerWord: { color: palette.white, fontSize: 20, fontWeight: '900', letterSpacing: -0.5 },
  signOut: { paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: '#41516B', borderRadius: 20 },
  signOutText: { color: '#D8DEEA', fontSize: 11, fontWeight: '700' },
  headerGreeting: { color: palette.white, fontSize: 24, fontWeight: '800', marginTop: 19 },
  headerSub: { color: '#B5C0D2', fontSize: 11, marginTop: 4 },
  content: { flex: 1 },
  contentPad: { padding: 17, paddingBottom: 28 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  eyebrow: { color: palette.purple, fontSize: 9, letterSpacing: 1.8, fontWeight: '900' },
  pageTitle: { color: palette.ink, fontSize: 22, fontWeight: '900', marginTop: 3 },
  rolePill: { backgroundColor: palette.purpleSoft, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 30 },
  rolePillText: { color: palette.purple, fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  errorBanner: { backgroundColor: '#FDECEE', color: palette.red, padding: 12, borderRadius: 11, marginBottom: 13, fontSize: 12, lineHeight: 17 },
  introCard: { backgroundColor: palette.navySoft, borderRadius: 18, padding: 18, marginBottom: 20 },
  introTitle: { color: palette.white, fontSize: 17, fontWeight: '800' },
  introBody: { color: '#D2D9E6', fontSize: 12, lineHeight: 18, marginTop: 6 },
  blockHeading: { color: palette.ink, fontSize: 15, fontWeight: '800', marginBottom: 11, marginTop: 8 },
  categoryRow: { paddingBottom: 12, gap: 8 },
  categoryChip: { borderWidth: 1, borderColor: palette.line, backgroundColor: palette.white, borderRadius: 24, paddingHorizontal: 13, paddingVertical: 10, marginRight: 2 },
  categoryChipSelected: { backgroundColor: palette.purpleSoft, borderColor: palette.purple },
  categoryChipText: { color: palette.muted, fontSize: 12, fontWeight: '700' },
  categoryChipTextSelected: { color: palette.purple },
  card: { backgroundColor: palette.white, borderRadius: 18, padding: 16, marginBottom: 13, borderWidth: 1, borderColor: '#EEF0F5' },
  activityActions: { alignItems: 'flex-start', marginBottom: 8 },
  notificationRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderTopWidth: 1, borderTopColor: '#F0F1F5' },
  notificationCopy: { flex: 1 },
  notificationTitle: { color: palette.ink, fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
  readLabel: { color: palette.green, fontSize: 11, fontWeight: '700' },
  readAction: { borderRadius: 9, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: palette.purpleSoft },
  readActionText: { color: palette.purple, fontSize: 11, fontWeight: '800' },
  closeConversation: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: palette.purpleSoft },
  closeConversationText: { color: palette.purple, fontSize: 12, fontWeight: '800' },
  messageList: { marginTop: 14, gap: 9 },
  messageBubble: { maxWidth: '88%', borderRadius: 13, padding: 11, borderWidth: 1 },
  messageOwn: { alignSelf: 'flex-end', backgroundColor: palette.purpleSoft, borderColor: '#DCD5FF' },
  messageOther: { alignSelf: 'flex-start', backgroundColor: '#F8F9FC', borderColor: palette.line },
  messageSender: { color: palette.ink, fontSize: 10, fontWeight: '900', marginBottom: 4 },
  messageBody: { color: palette.ink, fontSize: 13, lineHeight: 19 },
  messageTime: { color: palette.muted, fontSize: 9, marginTop: 6 },
  cardTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardKicker: { color: palette.purple, fontSize: 10, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.6, flex: 1 },
  statusPill: { fontSize: 9, fontWeight: '800', textTransform: 'capitalize', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 20, overflow: 'hidden' },
  itemTitle: { color: palette.ink, fontSize: 16, fontWeight: '800', marginTop: 10 },
  detailLine: { color: palette.muted, fontSize: 11, marginTop: 9 },
  disclosure: { color: palette.muted, fontSize: 11, lineHeight: 17, marginTop: 15 },
  emptyCard: { backgroundColor: palette.white, borderRadius: 18, padding: 20, alignItems: 'center', marginTop: 4 },
  emptyTitle: { color: palette.ink, fontSize: 15, fontWeight: '800' },
  skillList: { marginTop: 8 },
  skillChoice: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F0F1F5' },
  skillName: { color: palette.ink, fontSize: 13, flex: 1 },
  bottomNote: { color: '#8A91A2', fontSize: 10, lineHeight: 15, textAlign: 'center', marginVertical: 16, paddingHorizontal: 10 },
  tabBar: { backgroundColor: palette.white, borderTopWidth: 1, borderTopColor: palette.line, paddingTop: 9, paddingBottom: Platform.OS === 'ios' ? 8 : 11, flexDirection: 'row', justifyContent: 'space-around' },
  tabItem: { minWidth: 76, alignItems: 'center', gap: 3, paddingVertical: 2 },
  tabIcon: { color: '#8B93A4', fontSize: 20, fontWeight: '700' },
  tabLabel: { color: '#8B93A4', fontSize: 10, fontWeight: '700' },
  tabActive: { color: palette.purple }
});
