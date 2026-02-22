import { useState, useCallback, useRef, useEffect } from 'react';

interface UseVoiceInputOptions {
  onResult?: (transcript: string) => void;
  onError?: (error: string) => void;
  continuous?: boolean;
  language?: string;
}

interface UseVoiceInputReturn {
  isListening: boolean;
  isSupported: boolean;
  startListening: () => void;
  stopListening: () => void;
  toggleListening: () => void;
}

export function useVoiceInput(options: UseVoiceInputOptions = {}): UseVoiceInputReturn {
  const { continuous = true, language = 'en-US' } = options;
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const onResultRef = useRef(options.onResult);
  const onErrorRef = useRef(options.onError);
  const isListeningRef = useRef(false);
  const lastProcessedIndex = useRef(-1);

  onResultRef.current = options.onResult;
  onErrorRef.current = options.onError;

  const isSupported = typeof window !== 'undefined' && 
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  const createRecognition = useCallback(() => {
    if (!isSupported) return null;

    const SpeechRecognitionConstructor = (window as any).SpeechRecognition || 
      (window as any).webkitSpeechRecognition;
    
    if (!SpeechRecognitionConstructor) return null;
    
    const recognition = new SpeechRecognitionConstructor();
    
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = language;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: any) => {
      let finalTranscript = '';
      
      for (let i = lastProcessedIndex.current + 1; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          finalTranscript += result[0].transcript + ' ';
          lastProcessedIndex.current = i;
        }
      }
      
      if (onResultRef.current && finalTranscript.trim()) {
        onResultRef.current(finalTranscript.trim());
      }
    };

    recognition.onerror = (event: any) => {
      const errorType = event.error;
      console.log('Speech recognition event:', errorType);
      
      if (errorType === 'no-speech' || errorType === 'aborted') {
        return;
      }
      
      if (errorType === 'not-allowed') {
        isListeningRef.current = false;
        setIsListening(false);
        if (onErrorRef.current) {
          onErrorRef.current('not-allowed');
        }
      }
    };

    recognition.onend = () => {
      if (isListeningRef.current && continuous) {
        lastProcessedIndex.current = -1;
        setTimeout(() => {
          if (isListeningRef.current && recognitionRef.current) {
            try {
              recognitionRef.current.start();
            } catch (err) {
              console.log('Restart attempt:', err);
            }
          }
        }, 50);
      } else {
        setIsListening(false);
        lastProcessedIndex.current = -1;
      }
    };

    return recognition;
  }, [isSupported, continuous, language]);

  useEffect(() => {
    recognitionRef.current = createRecognition();
    
    return () => {
      isListeningRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch (e) {}
        recognitionRef.current = null;
      }
    };
  }, [createRecognition]);

  const startListening = useCallback(() => {
    if (!isSupported) {
      if (onErrorRef.current) onErrorRef.current('Speech recognition not supported');
      return;
    }

    if (isListeningRef.current) {
      return;
    }

    if (!recognitionRef.current) {
      recognitionRef.current = createRecognition();
    }

    if (!recognitionRef.current) {
      if (onErrorRef.current) onErrorRef.current('Could not create recognition');
      return;
    }

    try {
      lastProcessedIndex.current = -1;
      isListeningRef.current = true;
      setIsListening(true);
      recognitionRef.current.start();
    } catch (err: any) {
      console.log('Start error:', err);
      if (err.name === 'InvalidStateError') {
        setIsListening(true);
        isListeningRef.current = true;
      } else {
        isListeningRef.current = false;
        setIsListening(false);
        if (onErrorRef.current) {
          onErrorRef.current('Failed to start');
        }
      }
    }
  }, [isSupported, createRecognition]);

  const stopListening = useCallback(() => {
    isListeningRef.current = false;
    lastProcessedIndex.current = -1;
    
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (err) {}
    }
    setIsListening(false);
  }, []);

  const toggleListening = useCallback(() => {
    if (isListening || isListeningRef.current) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  return {
    isListening,
    isSupported,
    startListening,
    stopListening,
    toggleListening,
  };
}
