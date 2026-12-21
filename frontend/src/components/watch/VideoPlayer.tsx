import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Box } from '@chakra-ui/react';

export interface VideoPlayerHandle {
  togglePlay: () => void;
}

interface VideoPlayerProps {
  videoId: string;
  fileName: string;
  poster?: string;
  onEnded: () => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(
  function VideoPlayer({ videoId, fileName, poster, onEnded }, ref) {
    const videoRef = useRef<HTMLVideoElement>(null);
    // Reduced motion: do not start playing on its own; the viewer presses play.
    const [autoPlay] = useState(() => !prefersReducedMotion());

    useImperativeHandle(ref, () => ({
      togglePlay() {
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) {
          void video.play()?.catch(() => undefined);
        } else {
          video.pause();
        }
      },
    }));

    // Reload and replay when the clip changes.
    useEffect(() => {
      const video = videoRef.current;
      if (!video) return;
      video.load();
      if (autoPlay) void video.play()?.catch(() => undefined);
    }, [videoId, autoPlay]);

    return (
      <Box borderRadius="lg" overflow="hidden" bg="black">
        <video
          ref={videoRef}
          key={videoId}
          controls
          autoPlay={autoPlay}
          playsInline
          preload="metadata"
          src={`/api/videos/${videoId}/stream`}
          poster={poster}
          aria-label={`Clip ${fileName}`}
          onEnded={onEnded}
          style={{ width: '100%', maxHeight: '70vh', display: 'block' }}
        />
      </Box>
    );
  },
);
