import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Headphones,
  Smartphone,
  User,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { AutopsyScorecard } from './components/AutopsyScorecard';
import { DrillBrowser } from './components/DrillBrowser';
import { GradesView } from './components/GradesView';
import { GradingScreen } from './components/GradingScreen';
import { PocketCallScreen } from './components/PocketCallScreen';
import { ProblemBrief } from './components/ProblemBrief';
import { ProfileView } from './components/ProfileView';
import {
  APK_RELEASE_URL,
  endSession,
  fetchProblems,
  fetchQuota,
  fetchUserSessions,
  startSession,
} from './lib/api';
import {
  getStoredAuthUser,
  isSupabaseConfigured,
  restoreSessionOnBoot,
  signOut as supabaseSignOut,
  type AuthUser,
} from './lib/supabaseAuth';
import { GeminiLiveClient } from './lib/geminiLive';
import { initAnalytics, trackEvent } from './lib/analytics';
import {
  clearSavedSessions,
  computeDailyStreak,
  loadSavedSessions,
  mergeSavedSessions,
  saveCompletedSession,
  type SavedSessionRecord,
} from './lib/storage';
import type {
  AutopsyScorecard as ScorecardData,
  LiveSessionState,
  Problem,
  QuotaStatus,
  StartSessionResponse,
  TranscriptTurn,
} from './types';

type Tab = 'drills' | 'grades' | 'profile';
type Screen = 'tabs' | 'brief' | 'call' | 'grading' | 'autopsy';

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('drills');
  const [screen, setScreen] = useState<Screen>('tabs');

  const [problems, setProblems] = useState<Problem[]>([]);
  const [loadingProblems, setLoadingProblems] = useState(true);
  const [selectedProblem, setSelectedProblem] = useState<Problem | null>(null);

  const [savedSessions, setSavedSessions] = useState<SavedSessionRecord[]>(() =>
    loadSavedSessions()
  );
  const [authUser, setAuthUser] = useState<AuthUser | null>(() =>
    getStoredAuthUser()
  );
  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [activeRemainingSec, setActiveRemainingSec] = useState<number | null>(null);

  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sessionState, setSessionState] =
    useState<LiveSessionState>('connecting');
  const [timerStarted, setTimerStarted] = useState(false);
  const [liveCaption, setLiveCaption] = useState('');
  const [amplitude, setAmplitude] = useState(0);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);

  const [scorecard, setScorecard] = useState<ScorecardData | null>(null);
  const [finalDurationSec, setFinalDurationSec] = useState(0);
  const [finalTranscript, setFinalTranscript] = useState<TranscriptTurn[]>([]);
  const [finalAudioUploaded, setFinalAudioUploaded] = useState(false);
  const [isNewPersonalBest, setIsNewPersonalBest] = useState(false);

  const sessionMetaRef = useRef<StartSessionResponse | null>(null);
  const liveClientRef = useRef<GeminiLiveClient | null>(null);

  const refreshQuota = useCallback(() => {
    void fetchQuota().then((q) => {
      if (q) setQuota(q);
    });
  }, []);

  const supabaseConfigured = isSupabaseConfigured();
  const isPreviewMode = !supabaseConfigured;

  useEffect(() => {
    initAnalytics();
    trackEvent('page_view', { path: window.location.pathname });
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) {
      return;
    }
    let active = true;
    void restoreSessionOnBoot()
      .then((restored) => {
        if (active) {
          setAuthUser(restored);
        }
      })
      .catch(() => {
        if (active) {
          setAuthUser(null);
        }
      });

    return () => {
      active = false;
    };
  }, [supabaseConfigured]);

  useEffect(() => {
    if (supabaseConfigured && !authUser) {
      setProblems([]);
      setQuota(null);
      setLoadingProblems(false);
      return;
    }

    let active = true;
    setLoadingProblems(true);
    fetchProblems()
      .then((list) => {
        if (active) setProblems(list);
      })
      .finally(() => {
        if (active) setLoadingProblems(false);
      });

    if (supabaseConfigured) {
      void fetchQuota().then((q) => {
        if (active && q) setQuota(q);
      });
      void fetchUserSessions().then((cloudSessions) => {
        if (active && cloudSessions.length > 0) {
          setSavedSessions(mergeSavedSessions(cloudSessions));
        }
      });
    }

    return () => {
      active = false;
    };
  }, [authUser, supabaseConfigured]);

  useEffect(() => {
    return () => {
      if (liveClientRef.current) {
        liveClientRef.current.teardownImmediately();
        liveClientRef.current = null;
      }
    };
  }, []);

  const { streakDays, completedToday } = useMemo(
    () => computeDailyStreak(savedSessions),
    [savedSessions]
  );

  const bestScoresByProblem = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of savedSessions) {
      const prev = map[s.problem.id];
      if (prev === undefined || s.scorecard.overallScore > prev) {
        map[s.problem.id] = s.scorecard.overallScore;
      }
    }
    return map;
  }, [savedSessions]);

  const handleSelectProblem = useCallback((problem: Problem) => {
    trackEvent('drill_opened', { drill_id: problem.id, drill_title: problem.title });
    setSelectedProblem(problem);
    setError(null);
    setScreen('brief');
  }, []);

  const handleOpenSavedSession = useCallback((record: SavedSessionRecord) => {
    setSelectedProblem(record.problem);
    setScorecard(record.scorecard);
    setFinalDurationSec(record.durationSec);
    setFinalTranscript(record.transcript ?? []);
    setFinalAudioUploaded(Boolean(record.audioUploaded));
    setIsNewPersonalBest(false);
    setScreen('autopsy');
    trackEvent('scorecard_viewed', {
      drill_id: record.problem.id,
      drill_title: record.problem.title,
      overall_score: record.scorecard.overallScore,
    });
  }, []);

  const handleStartSession = useCallback(async () => {
    if (!selectedProblem || starting) return;
    if (isPreviewMode) {
      setError('API key not set — copy .env.example to .env and configure VITE_SUPABASE_URL & VITE_API_BASE_URL to enable live voice drills.');
      return;
    }
    setStarting(true);
    setError(null);
    setMuted(false);
    setPaused(false);
    setTimerStarted(false);
    setLiveCaption('');
    setAmplitude(0);
    setSessionState('connecting');

    try {
      const sessionMeta = await startSession(selectedProblem.id);
      sessionMetaRef.current = sessionMeta;
      trackEvent('drill_started', {
        drill_id: selectedProblem.id,
        drill_title: selectedProblem.title,
        session_id: sessionMeta.sessionId,
      });
      if (sessionMeta.quota) {
        setQuota(sessionMeta.quota);
        setActiveRemainingSec(
          sessionMeta.quota.isUnlimited
            ? null
            : (sessionMeta.quota.remainingSeconds ?? null)
        );
      } else {
        setActiveRemainingSec(null);
      }

      const client = new GeminiLiveClient(sessionMeta, {
        onStateChange: (next) => setSessionState(next),
        onAmplitude: (level) => setAmplitude(level),
        onFirstAiAudio: () => setTimerStarted(true),
        onCaptionUpdate: (caption) => setLiveCaption(caption),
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
      trackEvent('mic_toggled', { muted: next });
      return next;
    });
  }, []);

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      liveClientRef.current?.setPaused(next);
      return next;
    });
  }, []);

  const handleAskHint = useCallback(() => {
    trackEvent('hint_used', { drill_id: selectedProblem?.id ?? null });
    liveClientRef.current?.requestHint();
  }, [selectedProblem]);

  const handleEndAndGrade = useCallback(
    async (durationSec: number) => {
      if (ending || !selectedProblem) return;
      setEnding(true);
      setError(null);

      // 1. Synchronously cut off audio, close Gemini Live WebSocket, start background audio upload, and show Grading screen
      const client = liveClientRef.current;
      liveClientRef.current = null;

      setScreen('grading');

      try {
        const stopped = client
          ? client.stopAndStartUpload()
          : {
              transcript: [] as TranscriptTurn[],
              uploadPromise: Promise.resolve(false),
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

        let audioUploadDone = false;
        let audioUploadResult = false;
        void stopped.uploadPromise.then((ok) => {
          audioUploadDone = true;
          audioUploadResult = ok;
          if (ok) {
            setFinalAudioUploaded(true);
          }
        });

        // Fire POST /api/session/end concurrently — never block grading on the audio PUT upload
        const graded = await endSession({
          sessionId: sessionMeta.sessionId,
          problemId: selectedProblem.id,
          durationSec,
          transcript: stopped.transcript,
          audioUploaded: audioUploadDone ? audioUploadResult : true,
          clientTelemetry: stopped.telemetry,
        });

        const previousBest = bestScoresByProblem[selectedProblem.id];
        const beatPrevious =
          previousBest !== undefined && graded.overallScore > previousBest;

        const updatedHistory = saveCompletedSession({
          id: sessionMeta.sessionId,
          problem: selectedProblem,
          scorecard: graded,
          durationSec,
          completedAt: new Date().toISOString(),
          transcript: stopped.transcript,
          audioUploaded: audioUploadDone ? audioUploadResult : true,
        });
        setSavedSessions(updatedHistory);

        setFinalDurationSec(durationSec);
        setFinalTranscript(stopped.transcript);
        setFinalAudioUploaded(audioUploadDone ? audioUploadResult : false);
        setIsNewPersonalBest(beatPrevious);
        setScorecard(graded);
        setScreen('autopsy');
        trackEvent('drill_ended', {
          drill_id: selectedProblem.id,
          drill_title: selectedProblem.title,
          duration_sec: durationSec,
          overall_score: graded.overallScore,
        });
        trackEvent('scorecard_viewed', {
          drill_id: selectedProblem.id,
          drill_title: selectedProblem.title,
          overall_score: graded.overallScore,
        });
        refreshQuota();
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

  // Back button on Autopsy Scorecard always navigates to Grades tab
  const handleBackToGrades = useCallback(() => {
    setScorecard(null);
    setSelectedProblem(null);
    setError(null);
    setActiveTab('grades');
    setScreen('tabs');
  }, []);

  const handleRetryDrill = useCallback(() => {
    if (!selectedProblem) return;
    setScorecard(null);
    setError(null);
    setScreen('brief');
  }, [selectedProblem]);

  const handleNextDrill = useCallback(() => {
    if (problems.length === 0) {
      handleBackToGrades();
      return;
    }
    const idx = selectedProblem
      ? problems.findIndex((p) => p.id === selectedProblem.id)
      : -1;
    const nextProblem = problems[(idx + 1) % problems.length];
    setScorecard(null);
    setError(null);
    setSelectedProblem(nextProblem);
    setScreen('brief');
  }, [problems, selectedProblem, handleBackToGrades]);

  const handleAuthSuccess = useCallback(
    (user: AuthUser) => {
      setAuthUser(user);
      setError(null);
      refreshQuota();
    },
    [refreshQuota]
  );

  const handleSignOut = useCallback(async () => {
    trackEvent('logout', {});
    await supabaseSignOut();
    clearSavedSessions();
    setSavedSessions([]);
    setAuthUser(null);
    setQuota(null);
    setSelectedProblem(null);
    setScorecard(null);
    setScreen('tabs');
    setActiveTab('drills');
  }, []);

  const navigateTab = useCallback((tab: Tab) => {
    trackEvent('tab_switch', { tab });
    if (tab === 'grades') trackEvent('grades_viewed', {});
    if (tab === 'profile') trackEvent('profile_viewed', {});
    setActiveTab(tab);
    setScreen('tabs');
    setError(null);
  }, []);

  if (supabaseConfigured && !authUser) {
    return <AuthScreen onSuccess={handleAuthSuccess} />;
  }

  if (screen === 'call' && selectedProblem) {
    return (
      <PocketCallScreen
        problem={selectedProblem}
        sessionState={sessionState}
        timerStarted={timerStarted}
        liveCaption={liveCaption}
        amplitude={amplitude}
        muted={muted}
        paused={paused}
        ending={ending}
        error={error}
        remainingSeconds={activeRemainingSec}
        onToggleMute={handleToggleMute}
        onTogglePause={handleTogglePause}
        onAskHint={handleAskHint}
        onEndAndGrade={handleEndAndGrade}
      />
    );
  }

  if (screen === 'grading' && selectedProblem) {
    return (
      <GradingScreen
        error={error}
        onReturnToGrades={handleBackToGrades}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Desktop Fixed Left Sidebar (>= 1024px) */}
      <aside className="desktop-sidebar" aria-label="Primary navigation">
        <div className="sidebar-top">
          <button
            type="button"
            className="sidebar-brand"
            onClick={() => navigateTab('drills')}
          >
            <img
              src="/vocl-mark.svg"
              alt="Vocl"
              className="brand-mark-clean"
            />
            <span className="nav-brand-name">Vocl</span>
          </button>

          <nav className="sidebar-nav" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={screen === 'tabs' && activeTab === 'drills'}
              className={`sidebar-nav-item ${
                screen === 'tabs' && activeTab === 'drills' ? 'active' : ''
              }`}
              onClick={() => navigateTab('drills')}
            >
              <Headphones size={18} />
              <span>Drills</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={screen === 'tabs' && activeTab === 'grades'}
              className={`sidebar-nav-item ${
                screen === 'tabs' && activeTab === 'grades' ? 'active' : ''
              }`}
              onClick={() => navigateTab('grades')}
            >
              <Award size={18} />
              <span>Grades</span>
              {savedSessions.length > 0 && (
                <span className="sidebar-pill sidebar-pill-green">
                  {savedSessions.length}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={screen === 'tabs' && activeTab === 'profile'}
              className={`sidebar-nav-item ${
                screen === 'tabs' && activeTab === 'profile' ? 'active' : ''
              }`}
              onClick={() => navigateTab('profile')}
            >
              <User size={18} />
              <span>Profile</span>
            </button>
          </nav>
        </div>

        <div className="sidebar-footer">
          <a
            href={APK_RELEASE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="sidebar-app-btn"
          >
            <Smartphone size={16} className="sidebar-app-icon" />
            <span>Test on App</span>
          </a>
        </div>
      </aside>

      {/* Mobile Top Brand Header (< 1024px, shown on tab views) */}
      {screen === 'tabs' && (
        <header className="mobile-top-header">
          <button
            type="button"
            className="nav-brand-btn"
            onClick={() => navigateTab('drills')}
          >
            <img
              src="/vocl-mark.svg"
              alt="Vocl"
              className="brand-mark-clean"
            />
            <span className="nav-brand-name">Vocl</span>
          </button>
          <a
            href={APK_RELEASE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mobile-app-link"
          >
            <Smartphone size={14} />
            <span>Test on App</span>
          </a>
        </header>
      )}

      {/* Main Content Area */}
      <div className={`app-main ${screen === 'tabs' ? 'has-mobile-nav' : ''}`}>
        {isPreviewMode && (
          <div className="preview-mode-banner" role="status">
            Local preview mode — API keys not set. Copy <code>.env.example</code> to <code>.env</code> to enable live voice drills &amp; auth.
          </div>
        )}
        {screen === 'autopsy' && selectedProblem && scorecard ? (
          <AutopsyScorecard
            problem={selectedProblem}
            scorecard={scorecard}
            durationSec={finalDurationSec}
            transcript={finalTranscript}
            audioUploaded={finalAudioUploaded}
            isPersonalBest={isNewPersonalBest}
            onBackToDrills={handleBackToGrades}
            onRetryDrill={handleRetryDrill}
            onNextDrill={handleNextDrill}
          />
        ) : screen === 'brief' && selectedProblem ? (
          <ProblemBrief
            problem={selectedProblem}
            starting={starting}
            error={error}
            onBack={() => {
              setError(null);
              setScreen('tabs');
            }}
            onStart={handleStartSession}
          />
        ) : activeTab === 'grades' ? (
          <GradesView
            sessions={savedSessions}
            onOpenSession={handleOpenSavedSession}
            onGoToDrills={() => navigateTab('drills')}
          />
        ) : activeTab === 'profile' ? (
          <ProfileView
            quota={quota}
            authUser={authUser}
            onSignOut={() => void handleSignOut()}
          />
        ) : (
          <DrillBrowser
            problems={problems}
            loading={loadingProblems}
            streakDays={streakDays}
            completedToday={completedToday}
            bestScores={bestScoresByProblem}
            onSelectProblem={handleSelectProblem}
          />
        )}
      </div>

      {/* Mobile Bottom 3-Tab Navigation Bar (< 1024px) */}
      {screen === 'tabs' && (
        <nav className="mobile-bottom-nav" aria-label="Bottom navigation">
          <button
            type="button"
            className={`mob-tab ${activeTab === 'drills' ? 'active' : ''}`}
            onClick={() => navigateTab('drills')}
          >
            <Headphones size={20} />
            <span className="mob-tab-dot" />
            <span>Drills</span>
          </button>
          <button
            type="button"
            className={`mob-tab ${activeTab === 'grades' ? 'active' : ''}`}
            onClick={() => navigateTab('grades')}
          >
            <Award size={20} />
            <span className="mob-tab-dot" />
            <span>Grades</span>
          </button>
          <button
            type="button"
            className={`mob-tab ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => navigateTab('profile')}
          >
            <User size={20} />
            <span className="mob-tab-dot" />
            <span>Profile</span>
          </button>
        </nav>
      )}
    </div>
  );
}

export default App;
