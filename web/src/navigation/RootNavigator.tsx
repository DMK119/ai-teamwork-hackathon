import React from 'react';
import { Pressable, Text } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { colors } from '../theme';

import LoginScreen from '../screens/LoginScreen';
import ResidentListScreen from '../screens/shared/ResidentListScreen';
import ActivityLogScreen from '../screens/shared/ActivityLogScreen';
import UploadScreen from '../screens/specialist/UploadScreen';
import ConfirmDraftScreen from '../screens/specialist/ConfirmDraftScreen';
import NurseResidentDetailScreen from '../screens/nurse/ResidentDetailScreen';
import FamilyResidentDetailScreen from '../screens/family/ResidentDetailScreen';
import type { Role, UploadDraft } from '../types';

type RootStackParamList = {
  ResidentList: {
    nextScreen: string;
    role: Role;
  };
  Upload: {
    residentId: string;
    residentName: string;
  };
  ConfirmDraft: {
    draft: UploadDraft;
    residentId: string;
    residentName: string;
  };
  ResidentDetail: {
    residentId: string;
    residentName: string;
  };
  ActivityLog: {
    residentId: string;
  };
};

const Stack = createNativeStackNavigator<RootStackParamList>();

interface LogoutProps {
  onLogout: () => void;
}

function LogoutButton({ onLogout }: LogoutProps) {
  return (
    <Pressable onPress={onLogout} hitSlop={12}>
      <Text style={{ color: colors.primary, fontWeight: '600' }}>Switch role</Text>
    </Pressable>
  );
}

function SpecialistStack({ onLogout }: LogoutProps) {
  return (
    <Stack.Navigator screenOptions={{ headerShown: true }}>
      <Stack.Screen
        name="ResidentList"
        component={ResidentListScreen}
        options={{ title: 'Residents', headerRight: () => <LogoutButton onLogout={onLogout} /> }}
        initialParams={{ nextScreen: 'Upload', role: 'specialist' }}
      />
      <Stack.Screen name="Upload" component={UploadScreen} options={{ title: 'Add observation' }} />
      <Stack.Screen name="ConfirmDraft" component={ConfirmDraftScreen} options={{ title: 'Review & confirm' }} />
    </Stack.Navigator>
  );
}

function NurseStack({ onLogout }: LogoutProps) {
  return (
    <Stack.Navigator screenOptions={{ headerShown: true }}>
      <Stack.Screen
        name="ResidentList"
        component={ResidentListScreen}
        options={{ title: 'Residents', headerRight: () => <LogoutButton onLogout={onLogout} /> }}
        initialParams={{ nextScreen: 'ResidentDetail', role: 'nurse' }}
      />
      <Stack.Screen
        name="ResidentDetail"
        component={NurseResidentDetailScreen}
        options={({ route }) => ({ title: route.params.residentName })}
      />
      <Stack.Screen name="ActivityLog" component={ActivityLogScreen} options={{ title: 'Activity log' }} />
    </Stack.Navigator>
  );
}

function FamilyStack({ onLogout }: LogoutProps) {
  return (
    <Stack.Navigator screenOptions={{ headerShown: true }}>
      <Stack.Screen
        name="ResidentList"
        component={ResidentListScreen}
        options={{ title: 'Residents', headerRight: () => <LogoutButton onLogout={onLogout} /> }}
        initialParams={{ nextScreen: 'ResidentDetail', role: 'family' }}
      />
      <Stack.Screen
        name="ResidentDetail"
        component={FamilyResidentDetailScreen}
        options={({ route }) => ({ title: route.params.residentName })}
      />
    </Stack.Navigator>
  );
}

const ROLE_STACKS: Record<Role, React.ComponentType<LogoutProps>> = {
  specialist: SpecialistStack,
  nurse: NurseStack,
  family: FamilyStack,
};

interface RootNavigatorProps {
  role: Role | null;
  onLogin: (role: Role) => void;
  onLogout: () => void;
}

export default function RootNavigator({ role, onLogin, onLogout }: RootNavigatorProps) {
  const RoleStack = role ? ROLE_STACKS[role] : null;

  return (
    <NavigationContainer>
      {RoleStack ? <RoleStack onLogout={onLogout} /> : <LoginScreen onLogin={onLogin} />}
    </NavigationContainer>
  );
}
