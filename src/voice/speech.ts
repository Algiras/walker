/**
 * The browser's own speech recognition. It only fills the same path typed orders take. The microphone
 * opens on a press and closes after one phrase or a second press.
 */
interface Alternative { transcript: string }
interface ResultEvent { resultIndex: number; results: ArrayLike<ArrayLike<Alternative> & { isFinal: boolean }> }

export interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  processLocally?: boolean;
  onresult: ((e: ResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export interface RecognitionClass {
  new (): Recognition;
  /** Newer browsers can say whether they can recognise on the device. */
  available?(options: { langs: string[]; processLocally: boolean }): Promise<string>;
}

const LANG = "en-US";

export function recognitionClass(scope: object = globalThis): RecognitionClass | null {
  const s = scope as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return s.SpeechRecognition ?? s.webkitSpeechRecognition ?? null;
}

export async function onDevice(Class: RecognitionClass): Promise<boolean> {
  try {
    return (await Class.available?.({ langs: [LANG], processLocally: true })) === "available";
  } catch {
    return false;
  }
}

export interface ListenerHooks {
  heard: (text: string) => void;
  /** What is being said, before it is final. */
  partial: (text: string) => void;
  listening: (on: boolean) => void;
  problem: (message: string) => void;
}

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked for this page. You can still type.",
  "service-not-allowed": "This browser does not allow speech recognition here. You can still type.",
  "audio-capture": "No microphone was found. You can still type.",
  network: "Speech recognition needs a connection in this browser and could not reach it. You can still type.",
  "no-speech": "I heard nothing. Press Talk and try again.",
};

export class Listener {
  listening = false;
  private active: Recognition | null = null;

  constructor(private Class: RecognitionClass, private local: boolean, private hooks: ListenerHooks) {}

  start() {
    if (this.active) return;
    const r = new this.Class();
    r.lang = LANG;
    r.interimResults = true;
    r.continuous = false;
    if (this.local) r.processLocally = true;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript.trim();
        if (e.results[i].isFinal) this.hooks.heard(text);
        else this.hooks.partial(text);
      }
    };
    r.onerror = (e) => { if (e.error !== "aborted") this.hooks.problem(PROBLEMS[e.error] ?? `Speech recognition failed (${e.error}).`); };
    r.onend = () => {
      this.active = null;
      this.set(false);
    };
    this.active = r;
    try {
      r.start();
      this.set(true);
    } catch (e) {
      this.active = null;
      this.hooks.problem((e as Error).message);
    }
  }

  /** Ends the phrase; what was said so far is still delivered. */
  stop() { this.active?.stop(); }

  toggle() {
    if (this.listening) this.stop();
    else this.start();
  }

  private set(on: boolean) {
    this.listening = on;
    this.hooks.listening(on);
  }
}
