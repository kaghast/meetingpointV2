export type QuestionType = 
  | 'short_text' 
  | 'long_text' 
  | 'multiple_choice' 
  | 'true_false' 
  | 'rating_pool'
  | 'contact_form'
  | 'attendance';

export interface ContactFormValue {
  fullName: string;
  email: string;
  phone?: string;
}

export interface AttendanceLocation {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  altitude?: number | null;
  error?: string;
  capturedAt: string;
}

export interface AttendanceDeviceSignature {
  userAgent: string;
  platform: string;
  browser?: string;
  os?: string;
  screenResolution: string;
  colorDepth?: string | number;
  language: string;
  timezone: string;
  hardwareConcurrency?: number | string;
  touchSupport?: boolean;
  fingerprintHash?: string;
  ip?: string;
}

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  questionId: string;
  participantId: string;
  studentNumber: string;
  fullName: string;
  location: AttendanceLocation;
  deviceSignature: AttendanceDeviceSignature;
  submittedAt: string;
}

export interface Question {
  id: string;
  type: QuestionType;
  title: string;
  category?: string; // e.g. "Buz Kırıcı", "Quiz", "Strateji", "Geri Bildirim", "Teknoloji"
  tags?: string[];
  description?: string;
  options?: string[];
  allowMultiple?: boolean;
  ratingMax?: number; // 5 or 10
  ratingLabels?: { min: string; max: string };
  // Quiz specific fields
  isQuiz?: boolean;
  correctAnswer?: string | string[] | boolean | number;
  points?: number; // Default e.g. 10
  explanation?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Answer {
  id: string;
  sessionId?: string; // Associated meeting session ID
  questionId: string;
  participantId: string; // Anonymous random token
  participantName?: string; // Fun anonymous nickname e.g. "Kozmik Panda"
  participantAvatar?: string; // Fun emoji e.g. "🐼"
  type: QuestionType;
  value: string | string[] | number | boolean | ContactFormValue;
  submittedAt: string;
  isCorrect?: boolean;
  pointsEarned?: number;
}

export interface AnonymousFeedback {
  id: string;
  sessionId?: string; // Associated meeting session ID
  sessionCode?: string; // Associated meeting code e.g. "LIVE-2026"
  sessionTitle?: string; // Associated meeting title
  participantId: string;
  participantName?: string;
  participantAvatar?: string;
  message: string;
  category: 'feedback' | 'question' | 'suggestion';
  submittedAt: string;
  upvotes: number;
  isRead?: boolean; // Okundu / Okunmadı durumu
  isPublic?: boolean; // true: Herkes görebilir (varsayılan), false: Sadece admin görebilir
}

export interface LeaderboardEntry {
  participantId: string;
  participantName: string;
  participantAvatar: string;
  totalPoints: number;
  questionsAnswered: number;
  correctAnswersCount: number;
  lastActive: string;
}

export interface ParticipantProfile {
  id: string;
  name: string;
  avatar: string;
}

export interface MeetingSession {
  id: string;
  code: string; // e.g. "LIVE-2026"
  title: string; // Oturum Adı
  description?: string;
  date: string; // Tarih: YYYY-MM-DD
  startTime: string; // Başlangıç saati: HH:mm e.g. "14:00"
  endTime: string; // Bitiş saati: HH:mm e.g. "15:30"
  isArchived: boolean; // Arşivde mi?
  sessionEnded: boolean; // Oturum tamamlandı mı?
  showResultsToParticipants?: boolean; // Katılımcılara sonuçlar açık mı?
  pollStatus: 'open' | 'closed';
  activeQuestionId: string | null;
  assignedQuestionIds?: string[];
  attendanceExpiresAt?: number | null; // Timestamp (ms) when 90s attendance ends
  attendanceStartedAt?: number | null; // Timestamp (ms) when attendance started
  createdAt: string;
  updatedAt: string;
}

export type SlideInteractionType =
  | 'word_cloud'
  | 'multiple_choice'
  | 'open_ended'
  | 'rating'
  | 'contact_form';

export type SlideDisplayLayout = 'split' | 'full_results' | 'slide_only';

export interface SlideInteractionConfig {
  type: SlideInteractionType;
  question: string;
  subtitle?: string;
  options?: string[]; // multiple_choice options
  allowMultiple?: boolean; // multiple_choice or open_ended allow multiple
  maxEntries?: number; // word_cloud max entries per participant (default 3)
  ratingLabels?: { min: string; max: string }; // 5-star rating endpoint labels
  displayLayout?: SlideDisplayLayout; // default 'split' for google_slide, 'full_results' for interactive
}

export interface PresentationSlide {
  id: string;
  kind: 'google_slide' | 'interactive';
  title: string;
  googleSlideNumber?: number; // 1-based slide index in Google Slides
  googleSlideObjectId?: string; // Optional exact Google Slide ID e.g. "id.g2abc..." or "id.p3"
  interaction?: SlideInteractionConfig | null;
}

export interface Presentation {
  id: string;
  title: string;
  description?: string;
  googleSlidesUrl: string;
  googleSlidesId: string;
  isPublishedUrl: boolean;
  slides: PresentationSlide[];
  createdAt: string;
  updatedAt: string;
}

export interface PresentationSlideResponse {
  id: string;
  presentationId: string;
  slideId: string;
  participantId: string;
  participantName?: string;
  participantAvatar?: string;
  type: SlideInteractionType;
  value: string | string[] | number | ContactFormValue;
  submittedAt: string;
  highlighted?: boolean;
}

export interface WordCloudItem {
  word: string;
  count: number;
}

export interface ContactSubmissionEntry {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  submittedAt: string;
}

export interface PresentationSlideStats {
  slideId: string;
  type: SlideInteractionType;
  totalResponses: number;
  uniqueParticipants: number;
  wordCloud?: WordCloudItem[];
  choiceDistribution?: Record<string, number>;
  ratingAverage?: number;
  ratingDistribution?: Record<number, number>;
  contactEntries?: ContactSubmissionEntry[];
  openEndedEntries?: {
    id: string;
    text: string;
    participantName?: string;
    participantAvatar?: string;
    submittedAt: string;
    highlighted?: boolean;
  }[];
}

export interface LivePresentationState {
  isActive: boolean;
  presentationId: string | null;
  currentSlideIndex: number;
  votingLocked: boolean;
  showResultsOnScreen: boolean;
  displayLayoutOverride?: SlideDisplayLayout | null;
}

export interface LivePresentationPublicState {
  isActive: boolean;
  presentationId: string;
  presentationTitle: string;
  googleSlidesUrl: string;
  googleSlidesId: string;
  isPublishedUrl: boolean;
  currentSlideIndex: number;
  totalSlides: number;
  currentSlide: PresentationSlide | null;
  votingLocked: boolean;
  showResultsOnScreen: boolean;
  displayLayoutOverride?: SlideDisplayLayout | null;
  participantResponses: PresentationSlideResponse[];
  slideStats: PresentationSlideStats | null;
}

export interface SessionPublicState {
  sessionId: string;
  sessionCode: string;
  sessionTitle: string;
  sessionDate?: string;
  startTime?: string;
  endTime?: string;
  isArchived: boolean;
  activeQuestion: Question | null;
  pollStatus: 'open' | 'closed';
  showResultsToParticipants: boolean;
  activeParticipantCount: number;
  totalResponsesForActive: number;
  participantAnswer?: Answer | null;
  participantAttendanceRecord?: AttendanceRecord | null;
  attendanceExpiresAt?: number | null;
  attendanceSecondsLeft?: number | null;
  results?: QuestionResultsSummary | null;
  recentFeedback: AnonymousFeedback[];
  leaderboard?: LeaderboardEntry[];
  sessionEnded?: boolean;
  livePresentation?: LivePresentationPublicState | null;
}

export interface QuestionResultsSummary {
  questionId: string;
  type: QuestionType;
  totalVotes: number;
  choiceDistribution?: Record<string, number>;
  trueFalseDistribution?: { trueCount: number; falseCount: number };
  ratingAverage?: number;
  ratingDistribution?: Record<number, number>;
  attendanceRecordsCount?: number;
  contactEntries?: ContactSubmissionEntry[];
  textAnswers?: { 
    id: string; 
    text: string; 
    time: string; 
    participantName?: string; 
    participantAvatar?: string 
  }[];
  quizStats?: {
    correctCount: number;
    wrongCount: number;
    correctPercentage: number;
    correctAnswer?: string | string[] | boolean | number;
  };
}

export interface MeetingStoreData {
  adminPassword: string;
  activeSessionId: string;
  sessions: MeetingSession[];
  // Legacy / fallback fields maintained for backward compatibility
  sessionCode: string;
  sessionTitle: string;
  activeQuestionId: string | null;
  pollStatus: 'open' | 'closed';
  showResultsToParticipants: boolean;
  sessionEnded?: boolean;
  questions: Question[];
  answers: Answer[];
  attendanceRecords?: AttendanceRecord[];
  feedback: AnonymousFeedback[];
  participantProfiles?: Record<string, { name: string; avatar: string }>;
  presentations?: Presentation[];
  presentationResponses?: PresentationSlideResponse[];
  livePresentation?: LivePresentationState;
}
