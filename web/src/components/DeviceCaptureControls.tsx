import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing, touchTarget, typography } from '../theme';
import { uiText } from '../i18n';
import type { Language } from '../types';

const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_AUDIO_SECONDS = 60;

const fileControlStyle: React.CSSProperties = {
  width: '100%',
  minHeight: 52,
  border: `2px solid ${colors.border}`,
  borderRadius: 10,
  background: colors.surface,
  color: colors.text,
  fontSize: 18,
  padding: '10px 12px',
};

const mediaStyle: React.CSSProperties = {
  width: '100%',
  maxHeight: 460,
  borderRadius: 12,
  background: '#111111',
};

function stopTracks(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

function deviceErrorMessage(error: unknown, device: 'camera' | 'microphone'): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return `${device === 'camera' ? 'Camera' : 'Microphone'} access was blocked. Allow access in your browser settings, or use the file option below.`;
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return `No ${device} was found on this device. Use the file option below.`;
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return `The ${device} is already in use or could not be started. Close other apps using it and try again.`;
    }
  }
  return `The ${device} could not be started. Use a secure browser connection or the file option below.`;
}

function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [file]);

  return url;
}

export function PhotoCaptureInput({
  file,
  language = 'en',
  disabled = false,
  onChange,
}: {
  file: File | null;
  language?: Language;
  disabled?: boolean;
  onChange: (file: File | null) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const [cameraState, setCameraState] = useState<'idle' | 'requesting' | 'active'>('idle');
  const [cameraReady, setCameraReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewUrl = useObjectUrl(file);

  const releaseCamera = useCallback(() => {
    stopTracks(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releaseCamera();
    };
  }, [releaseCamera]);

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (cameraState !== 'active' || !video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => {
      if (mountedRef.current) {
        setError('The camera preview could not start. Try opening the camera again.');
      }
    });
  }, [cameraState]);

  const startCamera = async () => {
    setError(null);
    setCameraReady(false);
    releaseCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser does not support direct camera capture. Use the photo option below.');
      return;
    }
    setCameraState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      if (!mountedRef.current) {
        stopTracks(stream);
        return;
      }
      streamRef.current = stream;
      setCameraState('active');
    } catch (cameraError) {
      releaseCamera();
      if (!mountedRef.current) return;
      setCameraState('idle');
      setError(deviceErrorMessage(cameraError, 'camera'));
    }
  };

  const takePhoto = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setError('Wait for the camera preview, then take the photo again.');
      return;
    }

    const scale = Math.min(1, 2048 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) {
      setError('The photo could not be created. Try again or add a photo below.');
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.92)
    );
    if (!blob) {
      setError('The photo could not be created. Try again or add a photo below.');
      return;
    }
    if (!mountedRef.current) return;

    const capturedFile = new File([blob], `care-photo-${Date.now()}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
    onChange(capturedFile);
    releaseCamera();
    setCameraState('idle');
    setCameraReady(false);
    setError(null);
  };

  const choosePhoto = (selected: File | null) => {
    releaseCamera();
    setCameraState('idle');
    setCameraReady(false);
    if (selected && selected.size > MAX_PHOTO_BYTES) {
      onChange(null);
      setError('Choose a photo no larger than 25 MB.');
      return;
    }
    setError(null);
    onChange(selected);
  };

  return (
    <View style={styles.capturePanel}>
      <Text style={styles.sectionTitle}>
        {uiText(language, 'Take a photo now', '现在拍照')}
      </Text>
      <Text style={styles.helpText}>
        {uiText(language, 'Your browser will ask for camera access. The rear camera is preferred when available.', '浏览器将请求摄像头权限。如果可用，将优先使用后置摄像头。')}
      </Text>

      {cameraState === 'active' ? (
        <>
          <video
            aria-label="Live camera preview"
            autoPlay
            data-testid="camera-preview"
            muted
            onLoadedMetadata={() => setCameraReady(true)}
            playsInline
            ref={videoRef}
            style={mediaStyle}
          />
          <View style={styles.buttonRow}>
            <Pressable
              accessibilityRole="button"
              disabled={!cameraReady || disabled}
              onPress={takePhoto}
              style={[styles.primaryButton, (!cameraReady || disabled) && styles.disabledButton]}
              testID="take-photo"
            >
              <Text style={styles.primaryButtonText}>
                {uiText(language, 'Take photo', '拍照')}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => {
                releaseCamera();
                setCameraState('idle');
                setCameraReady(false);
              }}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>
                {uiText(language, 'Close camera', '关闭摄像头')}
              </Text>
            </Pressable>
          </View>
        </>
      ) : (
        <Pressable
          accessibilityRole="button"
          disabled={disabled || cameraState === 'requesting'}
          onPress={startCamera}
          style={[
            styles.primaryButton,
            (disabled || cameraState === 'requesting') && styles.disabledButton,
          ]}
          testID="start-camera"
        >
          <Text style={styles.primaryButtonText}>
            {cameraState === 'requesting'
              ? uiText(language, 'Opening camera…', '正在打开摄像头…')
              : file
                ? uiText(language, 'Retake with camera', '使用摄像头重拍')
                : uiText(language, 'Open camera', '打开摄像头')}
          </Text>
        </Pressable>
      )}

      {previewUrl && file ? (
        <View style={styles.previewPanel}>
          <img
            alt="Captured observation preview"
            data-testid="captured-photo-preview"
            src={previewUrl}
            style={mediaStyle}
          />
          <Text style={styles.selectedText}>
            {uiText(language, 'Ready', '已准备')}: {file.name}
          </Text>
        </View>
      ) : null}

      {error ? (
        <Text accessibilityLiveRegion="assertive" style={styles.errorText}>
          {error}
        </Text>
      ) : null}

      <View style={styles.fallbackPanel}>
        <Text style={styles.sectionTitle}>
          {uiText(language, 'Or add an existing photo', '或添加现有照片')}
        </Text>
        <input
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          aria-label="Choose capture source"
          capture="environment"
          data-testid="capture-file"
          disabled={disabled}
          onChange={(event) => choosePhoto(event.currentTarget.files?.[0] ?? null)}
          style={fileControlStyle}
          type="file"
        />
      </View>
    </View>
  );
}

type RecordingFormat = {
  mimeType: string;
  fileType: string;
  extension: 'webm' | 'm4a';
};

function recordingFormat(): RecordingFormat | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const formats: RecordingFormat[] = [
    { mimeType: 'audio/webm;codecs=opus', fileType: 'audio/webm', extension: 'webm' },
    { mimeType: 'audio/webm', fileType: 'audio/webm', extension: 'webm' },
    { mimeType: 'audio/mp4', fileType: 'audio/mp4', extension: 'm4a' },
  ];
  return formats.find((format) => MediaRecorder.isTypeSupported(format.mimeType)) ?? null;
}

function formatElapsed(seconds: number): string {
  const wholeSeconds = Math.min(MAX_AUDIO_SECONDS, Math.max(0, Math.floor(seconds)));
  const minutes = Math.floor(wholeSeconds / 60);
  const remainder = wholeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

async function audioDuration(file: File): Promise<number> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<number>((resolve, reject) => {
      const audio = new Audio();
      const timeout = window.setTimeout(() => reject(new Error('Audio metadata timed out.')), 5_000);
      const finish = (duration: number) => {
        window.clearTimeout(timeout);
        if (Number.isFinite(duration) && duration > 0) resolve(duration);
        else reject(new Error('Audio duration was unavailable.'));
      };
      audio.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Audio metadata could not be read.'));
      };
      audio.onloadedmetadata = () => finish(audio.duration);
      audio.preload = 'metadata';
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function VoiceRecorderInput({
  file,
  durationSeconds,
  language = 'en',
  disabled = false,
  fileInputLabel,
  fileInputTestId,
  testIdPrefix = '',
  onChange,
}: {
  file: File | null;
  durationSeconds: number | null;
  language?: Language;
  disabled?: boolean;
  fileInputLabel: string;
  fileInputTestId: string;
  testIdPrefix?: string;
  onChange: (file: File | null, durationSeconds: number | null) => void;
}) {
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const selectionRef = useRef(0);
  const [recorderState, setRecorderState] = useState<'idle' | 'requesting' | 'recording' | 'finishing'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [checkingFile, setCheckingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewUrl = useObjectUrl(file);

  const prefixed = (value: string) => `${testIdPrefix}${value}`;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseMicrophone = useCallback(() => {
    clearTimer();
    stopTracks(streamRef.current);
    streamRef.current = null;
  }, [clearTimer]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      selectionRef.current += 1;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.stop();
      }
      releaseMicrophone();
    };
  }, [releaseMicrophone]);

  const finishRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder?.state === 'recording') {
      setRecorderState('finishing');
      recorder.stop();
    }
  }, []);

  const startRecording = async () => {
    selectionRef.current += 1;
    setError(null);
    setElapsedSeconds(0);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('This browser does not support direct microphone recording. Add an audio file below.');
      return;
    }
    const format = recordingFormat();
    if (!format) {
      setError('This browser cannot create a supported WebM or M4A recording. Add an audio file below.');
      return;
    }

    setRecorderState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1,
        },
        video: false,
      });
      if (!mountedRef.current) {
        stopTracks(stream);
        return;
      }
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, { mimeType: format.mimeType });
      recorderRef.current = recorder;
      chunksRef.current = [];
      onChange(null, null);
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const measuredSeconds = Math.min(
          MAX_AUDIO_SECONDS,
          Math.max(0.1, (performance.now() - startedAtRef.current) / 1_000)
        );
        const blob = new Blob(chunksRef.current, { type: format.fileType });
        releaseMicrophone();
        recorderRef.current = null;
        if (!mountedRef.current) return;
        setRecorderState('idle');
        setElapsedSeconds(measuredSeconds);
        if (blob.size === 0) {
          setError('No sound was recorded. Check the microphone and try again.');
          return;
        }
        if (blob.size > MAX_AUDIO_BYTES) {
          setError('The recording is larger than 10 MB. Record a shorter voice memo.');
          return;
        }
        const recordedFile = new File(
          [blob],
          `care-voice-memo-${Date.now()}.${format.extension}`,
          { type: format.fileType, lastModified: Date.now() }
        );
        onChange(recordedFile, Number(measuredSeconds.toFixed(2)));
      };
      startedAtRef.current = performance.now();
      recorder.start(250);
      setRecorderState('recording');
      timerRef.current = window.setInterval(() => {
        const nextElapsed = (performance.now() - startedAtRef.current) / 1_000;
        setElapsedSeconds(Math.min(MAX_AUDIO_SECONDS, nextElapsed));
        if (nextElapsed >= MAX_AUDIO_SECONDS) finishRecording();
      }, 200);
    } catch (microphoneError) {
      recorderRef.current = null;
      releaseMicrophone();
      if (!mountedRef.current) return;
      setRecorderState('idle');
      setError(deviceErrorMessage(microphoneError, 'microphone'));
    }
  };

  const chooseAudio = async (selected: File | null) => {
    const selection = ++selectionRef.current;
    setError(null);
    onChange(null, null);
    if (!selected) return;
    if (selected.size > MAX_AUDIO_BYTES) {
      setError('Choose a voice memo no larger than 10 MB.');
      return;
    }
    setCheckingFile(true);
    try {
      const measuredSeconds = await audioDuration(selected);
      if (selection !== selectionRef.current || !mountedRef.current) return;
      if (measuredSeconds > MAX_AUDIO_SECONDS) {
        setError('Choose a voice memo no longer than 60 seconds.');
        return;
      }
      onChange(selected, Number(measuredSeconds.toFixed(2)));
      setElapsedSeconds(measuredSeconds);
    } catch {
      if (selection === selectionRef.current && mountedRef.current) {
        setError('The audio duration could not be checked. Record a memo here or choose another audio file.');
      }
    } finally {
      if (selection === selectionRef.current && mountedRef.current) setCheckingFile(false);
    }
  };

  return (
    <View style={styles.capturePanel}>
      <Text style={styles.sectionTitle}>
        {uiText(language, 'Record a voice memo now', '现在录制语音备忘')}
      </Text>
      <Text style={styles.helpText}>
        {uiText(language, 'Your browser will ask for microphone access. Recording stops automatically at 60 seconds.', '浏览器将请求麦克风权限。录音将在 60 秒后自动停止。')}
      </Text>

      {recorderState === 'recording' || recorderState === 'finishing' ? (
        <View style={styles.recordingPanel}>
          <Text accessibilityLiveRegion="polite" style={styles.recordingStatus}>
            {recorderState === 'finishing'
              ? uiText(language, 'Finishing recording…', '正在完成录音…')
              : uiText(language, 'Recording', '录音中')} · {formatElapsed(elapsedSeconds)} / 01:00
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={recorderState === 'finishing'}
            onPress={finishRecording}
            style={[styles.stopButton, recorderState === 'finishing' && styles.disabledButton]}
            testID={prefixed('stop-recording')}
          >
            <Text style={styles.stopButtonText}>
              {uiText(language, 'Stop recording', '停止录音')}
            </Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          disabled={disabled || recorderState === 'requesting'}
          onPress={startRecording}
          style={[
            styles.primaryButton,
            (disabled || recorderState === 'requesting') && styles.disabledButton,
          ]}
          testID={prefixed('start-recording')}
        >
          <Text style={styles.primaryButtonText}>
            {recorderState === 'requesting'
              ? uiText(language, 'Starting microphone…', '正在启动麦克风…')
              : file
                ? uiText(language, 'Record again', '重新录制')
                : uiText(language, 'Start recording', '开始录音')}
          </Text>
        </Pressable>
      )}

      {previewUrl && file ? (
        <View style={styles.previewPanel}>
          <audio
            aria-label="Recorded voice memo preview"
            controls
            data-testid={prefixed('recorded-audio')}
            src={previewUrl}
            style={{ width: '100%' }}
          />
          <Text style={styles.selectedText}>
            {uiText(language, 'Ready', '已准备')}: {file.name}
            {durationSeconds ? ` · ${durationSeconds.toFixed(1)} ${uiText(language, 'seconds', '秒')}` : ''}
          </Text>
        </View>
      ) : null}

      {error ? (
        <Text accessibilityLiveRegion="assertive" style={styles.errorText}>
          {error}
        </Text>
      ) : null}

      <View style={styles.fallbackPanel}>
        <Text style={styles.sectionTitle}>
          {uiText(language, 'Or add an existing voice memo', '或添加现有语音备忘')}
        </Text>
        <input
          accept=".wav,.mp3,.m4a,.webm,audio/wav,audio/mpeg,audio/mp4,audio/webm"
          aria-label={fileInputLabel}
          capture="user"
          data-testid={fileInputTestId}
          disabled={disabled || recorderState !== 'idle'}
          onChange={(event) => void chooseAudio(event.currentTarget.files?.[0] ?? null)}
          style={fileControlStyle}
          type="file"
        />
        {checkingFile ? (
          <Text accessibilityLiveRegion="polite" style={styles.helpText}>
            {uiText(language, 'Checking audio length…', '正在检查音频时长…')}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  capturePanel: { gap: spacing.sm },
  sectionTitle: { ...typography.body, color: colors.text, fontWeight: '800' },
  helpText: { ...typography.caption, color: colors.muted },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  primaryButton: {
    ...touchTarget,
    alignItems: 'center',
    alignSelf: 'flex-start',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
  },
  primaryButtonText: { color: colors.primaryText, fontSize: 18, fontWeight: '800' },
  secondaryButton: {
    ...touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
  },
  secondaryButtonText: { color: colors.primary, fontSize: 18, fontWeight: '800' },
  disabledButton: { opacity: 0.55 },
  previewPanel: {
    gap: spacing.sm,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    padding: spacing.md,
  },
  selectedText: { ...typography.body, color: colors.primary, fontWeight: '700' },
  fallbackPanel: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: spacing.sm,
    paddingTop: spacing.md,
  },
  errorText: {
    ...typography.body,
    color: colors.warningText,
    backgroundColor: colors.warningBackground,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: 10,
    padding: spacing.md,
  },
  recordingPanel: {
    gap: spacing.md,
    backgroundColor: colors.warningBackground,
    borderWidth: 2,
    borderColor: colors.warningBorder,
    borderRadius: 12,
    padding: spacing.md,
  },
  recordingStatus: { ...typography.body, color: colors.warningText, fontWeight: '800' },
  stopButton: {
    ...touchTarget,
    alignItems: 'center',
    alignSelf: 'flex-start',
    justifyContent: 'center',
    backgroundColor: '#8B1E1E',
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
  },
  stopButtonText: { color: colors.primaryText, fontSize: 18, fontWeight: '800' },
});
