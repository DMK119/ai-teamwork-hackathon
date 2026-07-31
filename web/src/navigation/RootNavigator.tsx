import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import BriefingPackScreen from '../screens/BriefingPackScreen';
import CaseHomeScreen from '../screens/CaseHomeScreen';
import CaseListScreen from '../screens/CaseListScreen';
import ConferenceScreen from '../screens/ConferenceScreen';
import DocumentReviewScreen from '../screens/DocumentReviewScreen';
import DocumentTranslationScreen from '../screens/DocumentTranslationScreen';
import UploadDocumentScreen from '../screens/UploadDocumentScreen';
import WelcomeScreen from '../screens/WelcomeScreen';
import type { CareSession, Language, Resident } from '../types';

type RootStackParamList = {
  Residents: undefined;
  ResidentHome: {
    residentId: string;
  };
  UploadDocument: {
    residentId: string;
  };
  DocumentReview: {
    residentId: string;
    draftId: string;
  };
  DocumentTranslation: {
    residentId: string;
    documentId: string;
  };
  BriefingPack: {
    residentId: string;
    packId: string;
  };
  Conference: {
    residentId: string;
    conferenceId: string;
  };
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function RootNavigator({
  session,
  onStart,
  onChangeLanguage,
  onReset,
}: {
  session: CareSession | null;
  onStart: (session: CareSession) => void;
  onChangeLanguage: (language: Language) => void;
  onReset: () => void;
}) {
  if (!session) {
    return <WelcomeScreen onStart={onStart} />;
  }

  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Residents">
          {({ navigation }) => (
            <CaseListScreen
              session={session}
              preferredLanguage={session.preferredLanguage}
              onChangeLanguage={onChangeLanguage}
              onReset={onReset}
              onOpenResident={(resident: Resident) =>
                navigation.navigate('ResidentHome', {
                  residentId: resident.id,
                })
              }
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="ResidentHome">
          {({ navigation, route }) => (
            <CaseHomeScreen
              residentId={route.params.residentId}
              actorId={session.actorId}
              canCoordinate={session.discipline === 'coordinator'}
              preferredLanguage={session.preferredLanguage}
              onBack={() => navigation.goBack()}
              onAddDocument={() =>
                navigation.navigate('UploadDocument', { residentId: route.params.residentId })
              }
              onOpenDocument={(documentId) =>
                navigation.navigate('DocumentTranslation', {
                  residentId: route.params.residentId,
                  documentId,
                })
              }
              onOpenBriefingPack={(packId) =>
                navigation.navigate('BriefingPack', {
                  residentId: route.params.residentId,
                  packId,
                })
              }
              onOpenConference={(conferenceId) =>
                navigation.navigate('Conference', {
                  residentId: route.params.residentId,
                  conferenceId,
                })
              }
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="BriefingPack">
          {({ navigation, route }) => (
            <BriefingPackScreen
              actorId={session.actorId}
              canCoordinate={session.discipline === 'coordinator'}
              packId={route.params.packId}
              onBack={() => navigation.goBack()}
              onOpenDocument={(documentId) =>
                navigation.navigate('DocumentTranslation', {
                  residentId: route.params.residentId,
                  documentId,
                })
              }
              onOpenConference={(conferenceId) =>
                navigation.navigate('Conference', {
                  residentId: route.params.residentId,
                  conferenceId,
                })
              }
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="Conference">
          {({ navigation, route }) => (
            <ConferenceScreen
              actorId={session.actorId}
              actorDiscipline={session.discipline}
              canCoordinate={session.discipline === 'coordinator'}
              conferenceId={route.params.conferenceId}
              onBack={() => navigation.goBack()}
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="DocumentTranslation">
          {({ navigation, route }) => (
            <DocumentTranslationScreen
              documentId={route.params.documentId}
              actorId={session.actorId}
              initialLanguage={session.preferredLanguage}
              onBack={() => navigation.goBack()}
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="UploadDocument">
          {({ navigation, route }) => (
            <UploadDocumentScreen
              residentId={route.params.residentId}
              actorId={session.actorId}
              onCancel={() => navigation.goBack()}
              onDraftReady={(draftId) =>
                navigation.replace('DocumentReview', {
                  residentId: route.params.residentId,
                  draftId,
                })
              }
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="DocumentReview">
          {({ navigation, route }) => (
            <DocumentReviewScreen
              draftId={route.params.draftId}
              actorId={session.actorId}
              onCancel={() => navigation.goBack()}
              onFinished={() =>
                navigation.navigate('ResidentHome', { residentId: route.params.residentId })
              }
            />
          )}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
