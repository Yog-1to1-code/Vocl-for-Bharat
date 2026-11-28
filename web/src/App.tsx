import { useCallback, useEffect, useRef, useState } from 'react';
import { AutopsyScorecard } from './components/AutopsyScorecard';
import { DrillBrowser } from './components/DrillBrowser';
import { PocketCallScreen } from './components/PocketCallScreen';
import { ProblemBrief } from './components/ProblemBrief';
import { endSession, fetchProblems, startSession } from './lib/api';
import { GeminiLiveClient } from './lib/geminiLive';
import type {
  AutopsyScorecard as ScorecardData,
  LiveSessionState,
  Problem,
  StartSessionResponse,
} from './types';

type Screen = 'browse' | 'brief' | 'call' | 'autopsy';

export function App() {
  const [screen, setScreen] = useState<Screen>('browse');
  const [problems, setProblems] = useState<Problem[]>([]);
  const [loadingProblems, setLoadingProblems] = useState(true);
  const [selectedProblem, setSelectedProblem] = useState<Problem | null>(null);

  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sessionState, setSessionState] = useState<LiveSessionState>('connecting');
  const [amplitude, setAmplitude] = useState(0);
  const [muted, setMuted] = useState(false);

  const [scorecard, setScorecard] = useState<ScorecardData | null>(null);
  const [finalDurationSec, setFinalDurationSec] = useState(0);

  const sessionMetaRef = useRef<StartSessionResponse | null>(null);
  const liveClientRef = useRef<GeminiLiveClient | null>(null);

  useEffect(() => {
    let active = true;
    fetchProblems()
      .then((list) => {
        if (active) setProblems(list);
      })
      .finally(() => {
        if (active) setLoadingProblems(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (liveClientRef.current) {
        void liveClientRef.current.stopAndUpload();
        liveClientRef.current = null;
      }
    };
  }, []);

  const handleSelectProblem = useCallback((problem: Problem) => {
    setSelectedProblem(problem);
    setError(null);
    setScreen('brief');
  }, []);

  const handleStartSession = useCallback(async () => {
    if (!selectedProblem || starting) return;
    setStarting(true);
    setError(null);
    setMuted(false);
    setAmplitude(0);
    setSessionState('connecting');

    try {
      const sessionMeta = await startSession(selectedProblem.id);
      sessionMetaRef.current = sessionMeta;

      const client = new GeminiLiveClient(sessionMeta, {
        onStateChange: (next) => setSessionState(next),
        onAmplitude: (level) => setAmplitude(level),
        onError: (msg) => setError(msg),
      });
      liveClientRef.current = client;

      setScreen('call');
      await client.connect();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to start live voice session.';
      setError(message);
      if (liveClientRef.current) {
        await liveClientRef.current.stopAndUpload();
        liveClientRef.current = null;
      }
      setScreen('brief');
    } finally {
      setStarting(false);
    }
  }, [selectedProblem, starting]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      liveClientRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleAskHint = useCallback(() => {
    liveClientRef.current?.requestHint();
  }, []);

  const handleEndAndGrade = useCallback(
    async (durationSec: number) => {
      if (ending || !selectedProblem) return;
      setEnding(true);
      setError(null);

      try {
        const client = liveClientRef.current;
        liveClientRef.current = null;

        const result = client
          ? await client.stopAndUpload()
          : {
              transcript: [],
              audioUploaded: false,
              telemetry: {
                connectLatencyMs: 0,
                bargeInCount: 0,
                toolCallCount: 0,
                hintsTriggered: 0,
                audioChunksSent: 0,
                audioChunksReceived: 0,
              },
            };

        const sessionMeta = sessionMetaRef.current;
        if (!sessionMeta) {
          throw new Error('Missing session metadata');
        }

        const graded = await endSession({
          sessionId: sessionMeta.sessionId,
          problemId: selectedProblem.id,
          durationSec,
          transcript: result.transcript,
          audioUploaded: result.audioUploaded,
          clientTelemetry: result.telemetry,
        });

        setFinalDurationSec(durationSec);
        setScorecard(graded);
        setScreen('autopsy');
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to grade session.'
        );
      } finally {
        setEnding(false);
      }
    },
    [ending, selectedProblem]
  );

  const handleReset = useCallback(() => {
    setScorecard(null);
    setSelectedProblem(null);
    setError(null);
    setScreen('browse');
  }, []);

  if (screen === 'call' && selectedProblem) {
    return (
      <PocketCallScreen
        problem={selectedProblem}
        sessionState={sessionState}
        amplitude={amplitude}
        muted={muted}
        ending={ending}
        error={error}
        onToggleMute={handleToggleMute}
        onAskHint={handleAskHint}
        onEndAndGrade={handleEndAndGrade}
      />
    );
  }

  if (screen === 'autopsy' && selectedProblem && scorecard) {
    return (
      <AutopsyScorecard
        problem={selectedProblem}
        scorecard={scorecard}
        durationSec={finalDurationSec}
        onTryAnother={handleReset}
      />
    );
  }

  if (screen === 'brief' && selectedProblem) {
    return (
      <ProblemBrief
        problem={selectedProblem}
        starting={starting}
        error={error}
        onBack={() => {
          setError(null);
          setScreen('browse');
        }}
        onStart={handleStartSession}
      />
    );
  }

  return (
    <DrillBrowser
      problems={problems}
      loading={loadingProblems}
      onSelectProblem={handleSelectProblem}
    />
  );
}

export default App;
