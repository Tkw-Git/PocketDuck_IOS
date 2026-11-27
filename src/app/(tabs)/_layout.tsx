import React from 'react';
import { Pressable, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../ui/theme';
import { AddTabButton } from '../../ui/AddMenu';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const icon = (name: IconName) =>
  function TabIcon({ color, size }: { color: unknown; size: number }) {
    return <Ionicons name={name} color={typeof color === "string" ? color : undefined} size={size} />;
  };

function HomeHeaderButtons() {
  const router = useRouter();
  // 40dp circle + 4dp hit slop = a 48dp touch target; the 12dp gap keeps the two targets from overlapping.
  const btn = { width: 40, height: 40, borderRadius: 20, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: colors.card };
  const slop = { top: 4, bottom: 4, left: 4, right: 4 };
  return (
    <View style={{ flexDirection: 'row', gap: 12, marginRight: 16 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Search transactions" onPress={() => router.push('/transactions')} hitSlop={slop} style={btn}>
        <Ionicons name="search" size={20} color={colors.text} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push('/settings')} hitSlop={slop} style={btn}>
        <Ionicons name="settings-outline" size={20} color={colors.text} />
      </Pressable>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        // `sub` (5.2:1), not `faint` (2.5:1): inactive labels are text and must stay readable.
        tabBarInactiveTintColor: colors.sub,
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: '800', color: colors.text },
        sceneStyle: { backgroundColor: colors.bg },
        tabBarLabelStyle: { fontSize: 11 },
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.line },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home'), headerRight: () => <HomeHeaderButtons /> }} />
      <Tabs.Screen name="transactions" options={{ title: 'Activity', tabBarIcon: icon('list'), tabBarLabel: 'Activity' }} />
      <Tabs.Screen name="add" options={{ title: 'Add', tabBarLabel: () => null, tabBarButton: () => <AddTabButton /> }} />
      <Tabs.Screen name="networth" options={{ title: 'Net Worth', tabBarIcon: icon('trending-up') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('menu') }} />
    </Tabs>
  );
}
