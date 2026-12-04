import React, { useEffect, useRef } from 'react';
import { StatusBar, ActivityIndicator, View, Platform } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { NavigationContainer, NavigationContainerRef } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import * as Notifications from 'expo-notifications';
import { Home, CheckSquare, Boxes, MessageSquare, Menu } from 'lucide-react-native';

import { AuthProvider, useAuth } from './src/context/AuthContext';
import { DialogProvider } from './src/context/DialogContext';
import { TopBar } from './src/components/TopBar';
import { LoginScreen } from './src/screens/LoginScreen';
import { AsosiyScreen } from './src/screens/AsosiyScreen';
import { TopshiriqlarScreen } from './src/screens/TopshiriqlarScreen';
import { OmborVaznScreen } from './src/screens/OmborVaznScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { KoproqScreen } from './src/screens/KoproqScreen';
import { getRoleConfig } from './src/config/roleConfig';
import { api } from './src/services/api';
import { COLORS } from './src/theme';

const Tab = createBottomTabNavigator();

function MainTabs() {
  const { user } = useAuth();
  const rc = getRoleConfig(user?.role);
  const allowed = rc.allowedTabs;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <TopBar />
      <Tab.Navigator
        screenOptions={{
          headerShown: false,
          tabBarStyle: {
            backgroundColor: COLORS.bg,
            borderTopColor: COLORS.border,
            borderTopWidth: 1,
            height: 64,
            paddingBottom: 8,
            paddingTop: 6,
          },
          tabBarActiveTintColor: COLORS.primary,
          tabBarInactiveTintColor: COLORS.textDim,
          tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        }}
      >
        {allowed.includes('Asosiy') && (
          <Tab.Screen
            name="Asosiy"
            component={AsosiyScreen}
            options={{
              tabBarIcon: ({ color, size }) => <Home color={color} size={size} />,
            }}
          />
        )}
        {allowed.includes('Topshiriqlar') && (
          <Tab.Screen
            name="Topshiriqlar"
            component={TopshiriqlarScreen}
            options={{
              tabBarIcon: ({ color, size }) => <CheckSquare color={color} size={size} />,
            }}
          />
        )}
        {allowed.includes('OmborVazn') && (
          <Tab.Screen
            name="OmborVazn"
            component={OmborVaznScreen}
            options={{
              title: rc.showWeightsTab && !rc.showInventoryTab ? 'Vazn' : rc.showInventoryTab && !rc.showWeightsTab ? 'Ombor' : 'Ombor & Vazn',
              tabBarIcon: ({ color, size }) => <Boxes color={color} size={size} />,
            }}
          />
        )}
        {allowed.includes('Chat') && (
          <Tab.Screen
            name="Chat"
            component={ChatScreen}
            options={{
              tabBarIcon: ({ color, size }) => <MessageSquare color={color} size={size} />,
            }}
          />
        )}
        {allowed.includes('Koproq') && (
          <Tab.Screen
            name="Koproq"
            component={KoproqScreen}
            options={{
              title: 'Ko‘proq',
              tabBarIcon: ({ color, size }) => <Menu color={color} size={size} />,
            }}
          />
        )}
      </Tab.Navigator>
    </View>
  );
}

function RootNavigator() {
  const { user, loading } = useAuth();
  const navRef = useRef<NavigationContainerRef<any>>(null);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const url = response.notification.request.content.data?.url as string | undefined;
      if (!user || !navRef.current) return;
      const rc = getRoleConfig(user.role);
      if (url === '/tasks' && rc.allowedTabs.includes('Topshiriqlar')) {
        navRef.current.navigate('Topshiriqlar');
      } else if (url === '/chat' && rc.allowedTabs.includes('Chat')) {
        navRef.current.navigate('Chat');
      } else {
        navRef.current.navigate('Asosiy');
      }
    });
    return () => sub.remove();
  }, [user?.role]);

  // Live poller for new tasks & chat announcements (works even without Firebase FCM)
  const seenTaskIdRef = useRef<number>(0);
  const seenChatIdRef = useRef<number>(0);

  useEffect(() => {
    if (Platform.OS === 'web' || !user) return;
    let active = true;

    const pollUpdates = async (initial: boolean) => {
      try {
        const [tRes, cRes] = await Promise.all([
          api.get(`/api/tasks?viewerRole=${user.role}`),
          api.get('/api/chat'),
        ]);
        if (!active) return;

        if (Array.isArray(tRes.data) && tRes.data.length > 0) {
          const maxId = Math.max(...tRes.data.map((t: any) => Number(t.id) || 0));
          if (initial) {
            seenTaskIdRef.current = maxId;
          } else if (maxId > seenTaskIdRef.current) {
            const newest = tRes.data.find((t: any) => Number(t.id) === maxId);
            seenTaskIdRef.current = maxId;
            if (newest && newest.status !== 'bajarildi' && newest.status !== 'tasdiqlandi') {
              await Notifications.scheduleNotificationAsync({
                content: {
                  title: `📋 Yangi topshiriq: ${newest.title}`,
                  body: newest.description || 'Sizga yangi vazifa biriktirildi',
                  sound: 'default',
                  data: { url: '/tasks' },
                },
                trigger: null,
              });
            }
          }
        }

        if (Array.isArray(cRes.data) && cRes.data.length > 0) {
          const maxChatId = Math.max(...cRes.data.map((m: any) => Number(m.id) || 0));
          if (initial) {
            seenChatIdRef.current = maxChatId;
          } else if (maxChatId > seenChatIdRef.current) {
            const newestMsg = cRes.data.find((m: any) => Number(m.id) === maxChatId);
            seenChatIdRef.current = maxChatId;
            if (newestMsg && newestMsg.isAnnouncement && newestMsg.senderName !== user.fullName) {
              await Notifications.scheduleNotificationAsync({
                content: {
                  title: `📢 Muhim E’lon (${newestMsg.senderName})`,
                  body: newestMsg.message,
                  sound: 'default',
                  data: { url: '/chat' },
                },
                trigger: null,
              });
            }
          }
        }
      } catch { }
    };

    pollUpdates(true);
    const timer = setInterval(() => pollUpdates(false), 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user?.id, user?.role]);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navRef}>
      {user ? <MainTabs /> : <LoginScreen />}
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.bg }}>
        <StatusBar barStyle="light-content" />
        <AuthProvider>
          <DialogProvider>
            <RootNavigator />
          </DialogProvider>
        </AuthProvider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
