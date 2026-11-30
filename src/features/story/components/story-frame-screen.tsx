import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import Chip from '@/components/ui/chip';
import ClickPressable from '@/components/ui/click-pressable';
import GlassIconButton from '@/components/ui/glass-icon-button';
import Icon from '@/components/ui/icon';
import JellyButton from '@/components/ui/jelly-button';
import Stage from '@/components/ui/stage';
import { PAPER, STAR } from '@/constants/colors';
import { FONT } from '@/constants/fonts';
import { RADIUS, SCREEN } from '@/constants/layout';
import { TYPE } from '@/constants/typography';
import { useBgmDuckWhileFocused } from '@/features/sound/hooks/use-bgm-pause';
import type { StoryPage, StoryVocab } from '@/features/story/api/types';
import StoryNarrationButton from '@/features/story/components/story-narration-button';
import StoryVocabSheet from '@/features/story/components/story-vocab-sheet';
import type { StoryNarration } from '@/features/story/hooks/use-story-narration';

const PAPER_INK_2 = '#6B6790';

type Props = {
  title: string | null;
  authorName?: string;
  vocab?: StoryVocab[];
  pages: StoryPage[];
  totalPages: number;
  // 아직 뒷이야기를 받고 있어요.
  streaming: boolean;
  // 다 만든 뒤 빠진 그림을 채우는 중이에요. 그림 없는 쪽에 기본 그림 대신 "그리는 중" 을 보여 줘요.
  drawing?: boolean;
  // 불러오기 · 생성 실패 문구
  error: string | null;
  // 생성 또는 조회 실패 시 호출하는 재시도 동작입니다.
  onRetry?: () => void;
  retryLabel?: string;
  retrying?: boolean;
  onHome: () => void;
  onCommentary?: () => void;
  narration?: StoryNarration;
  // 화면 위에 띄울 모달. (Stage 안 마지막 자식으로 그려요)
  overlay?: ReactNode;
};

// 동화 페이지 프레임 — SSE 로 들어오는 글 · 그림을 받는 대로 채워요.
// 책 속지 Paper · 보라 표지 · 본문 ONE Mobile POP 21.5 / 1.75
// 생성 중 화면과 저장된 동화 읽기 화면에서 함께 사용해요.
export default function StoryFrameScreen({
  title,
  authorName,
  vocab = [],
  pages,
  totalPages,
  streaming,
  drawing = false,
  error,
  onRetry,
  retryLabel = '다시 만들기',
  retrying = false,
  onHome,
  onCommentary,
  narration,
  overlay,
}: Props) {
  // 동화를 읽는 동안 배경음악은 속삭이는 정도로 줄여서 낭독이 잘 들리게 해요.
  useBgmDuckWhileFocused();
  const [activeSentence, setActiveSentence] = useState<number | null>(null);
  const [index, setIndex] = useState(0);
  const [vocabOpen, setVocabOpen] = useState(false);
  const [autoReadPage, setAutoReadPage] = useState<number | null>(null);
  const [turning, setTurning] = useState(false);
  const [angle] = useState(() => new Animated.Value(0));
  const [turnTarget, setTurnTarget] = useState<{
    index: number;
    step: -1 | 1;
  } | null>(null);
  const turnLock = useRef(false);
  const page = pages[index];
  const illustrationPage = turnTarget?.step === -1 ? pages[turnTarget.index] : page;
  const textPage = turnTarget?.step === 1 ? pages[turnTarget.index] : page;
  const sentences = useMemo(() => page?.sentences ?? [page?.text ?? ''], [page]);
  const handleNarrationProgress = useCallback(
    (time: number, duration: number, playing: boolean) => {
      if (!playing || duration <= 0) {
        setActiveSentence(null);
        return;
      }
      // API가 문장별 타임스탬프를 제공하기 전까지 문장 길이로 강조 구간을 추정해요.
      const totalLength = sentences.reduce((sum, sentence) => sum + sentence.length, 0);
      const position = Math.min(time / duration, 1) * totalLength;
      let end = 0;
      const active = sentences.findIndex((sentence) => {
        end += sentence.length;
        return position < end;
      });
      setActiveSentence(active < 0 ? null : active);
    },
    [sentences],
  );
  const progress = totalPages > 0 && page ? Math.min((index + 1) / totalPages, 1) : 0;
  // 다음 쪽은 글이 한 글자라도 도착해야 넘길 수 있어요.
  const hasNext = index < totalPages - 1;
  const canNext = hasNext && !!pages[index + 1]?.text;
  const writing = streaming && !!page && (!pages[index + 1]?.text || !page.imageUrl);
  const waitingImage = streaming || drawing;
  useFocusEffect(
    useCallback(() => {
      return () => {
        angle.stopAnimation();
        angle.setValue(0);
        turnLock.current = false;
        setTurning(false);
        setTurnTarget(null);
        setAutoReadPage(null);
      };
    }, [angle]),
  );

  const turnPage = useCallback(
    (step: -1 | 1, continueReading: boolean) => {
      const nextIndex = index + step;
      if (vocabOpen || turnLock.current) return;
      if (nextIndex < 0 || nextIndex >= totalPages) return;
      if (!pages[nextIndex]?.text) return;

      turnLock.current = true;
      setTurning(true);
      setActiveSentence(null);
      setAutoReadPage(null);

      setTurnTarget({ index: nextIndex, step });
      angle.setValue(0);

      // 다음: 오른쪽 종이를 왼쪽으로. 이전: 왼쪽 종이를 오른쪽으로.
      Animated.timing(angle, {
        toValue: step === 1 ? -180 : 180,
        duration: 450,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (!finished) return;

        setIndex(nextIndex);
        setTurnTarget(null);
        turnLock.current = false;
        setAutoReadPage(continueReading ? nextIndex : null);
        setTurning(false);
        // 각도는 다음 이동을 시작할 때 초기화해요. 이전 내용이 다시 보이지 않게 해요.
      });
    },
    [angle, index, pages, totalPages, vocabOpen],
  );

  const movePage = useCallback((step: -1 | 1) => turnPage(step, false), [turnPage]);

  const handleNarrationFinished = useCallback(() => {
    turnPage(1, true);
  }, [turnPage]);

  /* eslint-disable react-hooks/refs -- PanResponder에 전달한 콜백은 터치 이벤트에서 실행돼요. */
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          gesture.numberActiveTouches === 1 &&
          Math.abs(gesture.dx) > 12 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderRelease: (_, gesture) => {
          if (Math.abs(gesture.dx) < 50 || Math.abs(gesture.dx) <= Math.abs(gesture.dy) * 1.5) {
            return;
          }

          movePage(gesture.dx < 0 ? 1 : -1);
        },
        onPanResponderTerminationRequest: () => true,
      }),
    [movePage],
  );
  /* eslint-enable react-hooks/refs */

  return (
    <Stage>
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents={vocabOpen || turning || overlay ? 'none' : 'auto'}
        accessibilityElementsHidden={vocabOpen || Boolean(overlay)}
        importantForAccessibility={vocabOpen || overlay ? 'no-hide-descendants' : 'auto'}
      >
        <View style={styles.header}>
          {authorName?.trim() ? (
            <View style={styles.authorBadge}>
              <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.authorText}>
                글 · {authorName} 작가
              </Text>
            </View>
          ) : null}
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            accessibilityRole="header"
            style={styles.title}
          >
            {title ?? '제목을 짓는 중…'}
          </Text>
          {streaming ? <Chip label="뒷이야기를 쓰는 중" tone="mint" /> : null}
        </View>

        <View collapsable={false} style={styles.book} {...panResponder.panHandlers}>
          <Cover />
          <View style={[styles.leaf, styles.leftLeaf]}>
            <StoryIllustration
              key={`${illustrationPage?.page ?? index}:${illustrationPage?.imageUrl ?? 'empty'}`}
              imageUrl={illustrationPage?.imageUrl ?? null}
              pageNumber={illustrationPage?.page ?? index + 1}
              streaming={waitingImage}
            />
          </View>
          <View style={[styles.leaf, styles.rightLeaf]}>
            <ScrollView key={textPage?.page ?? index} style={styles.bodyScroll}>
              <Text selectable style={styles.body}>
                {turning
                  ? textPage?.text
                  : sentences.map((sentence, sentenceIndex) => (
                      <Text
                        key={sentenceIndex}
                        style={sentenceIndex === activeSentence ? styles.highlight : undefined}
                      >
                        {sentence}
                        {sentenceIndex < sentences.length - 1 ? '\n' : ''}
                      </Text>
                    ))}
                {writing && !turning ? <Text style={styles.caret}> ▍</Text> : null}
              </Text>
            </ScrollView>
            {!turning && !streaming && !error && totalPages > 0 && index === totalPages - 1 ? (
              <View style={styles.completionActions}>
                <ClickPressable
                  accessibilityRole="button"
                  accessibilityLabel="메인으로"
                  onPress={onHome}
                  style={({ pressed }) => [styles.completionHome, pressed && styles.pressedButton]}
                >
                  <Icon name="home" color={PAPER.ink} scale={0.8} />
                  <Text maxFontSizeMultiplier={1.2} style={styles.completionHomeText}>
                    메인으로
                  </Text>
                </ClickPressable>
                {onCommentary ? (
                  <JellyButton
                    label="동화 해설"
                    height={40}
                    onPress={onCommentary}
                    style={styles.completionCommentary}
                  />
                ) : null}
              </View>
            ) : null}
            <Text style={styles.pageNo}>
              {textPage?.page ?? index + 1} / {totalPages || '…'}
            </Text>
          </View>

          {turnTarget ? (
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={StyleSheet.absoluteFill}
            >
              <Animated.View
                style={[
                  styles.turnFace,
                  turnTarget.step === 1
                    ? [styles.turnFromRight, styles.rightLeaf]
                    : [styles.turnFromLeft, styles.leftLeaf],
                  {
                    transform: [
                      { perspective: 1600 },
                      {
                        rotateY: angle.interpolate({
                          inputRange: [-180, 180],
                          outputRange: ['-180deg', '180deg'],
                        }),
                      },
                    ],
                  },
                ]}
              >
                {turnTarget.step === 1 ? (
                  <Text maxFontSizeMultiplier={1.2} style={styles.body}>
                    {page?.text}
                  </Text>
                ) : (
                  <StoryIllustration
                    imageUrl={page?.imageUrl ?? null}
                    pageNumber={page?.page ?? index + 1}
                    streaming={waitingImage}
                  />
                )}
              </Animated.View>

              <Animated.View
                style={[
                  styles.turnFace,
                  turnTarget.step === 1
                    ? [styles.turnFromLeft, styles.leftLeaf]
                    : [styles.turnFromRight, styles.rightLeaf],
                  {
                    transform: [
                      { perspective: 1600 },
                      {
                        rotateY: angle.interpolate({
                          inputRange: [-180, 180],
                          outputRange:
                            turnTarget.step === 1 ? ['0deg', '360deg'] : ['-360deg', '0deg'],
                        }),
                      },
                    ],
                  },
                ]}
              >
                {turnTarget.step === 1 ? (
                  <StoryIllustration
                    imageUrl={pages[turnTarget.index]?.imageUrl ?? null}
                    pageNumber={pages[turnTarget.index]?.page ?? turnTarget.index + 1}
                    streaming={waitingImage}
                  />
                ) : (
                  <Text maxFontSizeMultiplier={1.2} style={styles.body}>
                    {pages[turnTarget.index]?.text}
                  </Text>
                )}
              </Animated.View>
            </View>
          ) : null}
        </View>

        {error ? (
          <Text accessibilityRole="alert" style={[TYPE.caption, styles.error]}>
            {error}
          </Text>
        ) : null}

        <ClickPressable
          accessibilityRole="button"
          accessibilityLabel="이전 쪽"
          accessibilityState={{ disabled: index === 0 || turning }}
          disabled={index === 0 || turning}
          onPress={() => movePage(-1)}
          style={({ pressed }) => [
            styles.pageButton,
            styles.previousButton,
            (index === 0 || turning) && styles.disabledButton,
            pressed && styles.pressedButton,
          ]}
        >
          <Icon name="chevronLeft" scale={0.8} />
        </ClickPressable>

        {hasNext ? (
          <ClickPressable
            accessibilityRole="button"
            accessibilityLabel={!canNext ? '다음 쪽을 쓰는 중' : '다음 쪽'}
            accessibilityState={{ disabled: !canNext || turning }}
            disabled={!canNext || turning}
            onPress={() => movePage(1)}
            style={({ pressed }) => [
              styles.pageButton,
              styles.nextButton,
              (!canNext || turning) && styles.disabledButton,
              pressed && styles.pressedButton,
            ]}
          >
            <View style={styles.rightArrow} pointerEvents="none">
              <Icon name="chevronLeft" scale={0.8} />
            </View>
          </ClickPressable>
        ) : null}

        {onRetry ? (
          <View style={styles.retryButton}>
            <JellyButton label={retryLabel} height={36} onPress={onRetry} disabled={retrying} />
          </View>
        ) : null}
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="동화 읽기 진행률"
          accessibilityValue={{
            min: 0,
            max: 100,
            now: Math.round(progress * 100),
          }}
          style={styles.progressTrack}
        >
          <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
        </View>
        <GlassIconButton
          icon="book"
          label="단어장 열기"
          onPress={() => setVocabOpen(true)}
          style={styles.vocabButton}
        />

        {!turning ? (
          <StoryNarrationButton
            key={`${index}:${page?.ttsUrl ?? 'empty'}`}
            uri={page?.ttsUrl ?? null}
            generationMessage={
              [narration?.message, narration?.diagnostics].filter(Boolean).join('\n') || undefined
            }
            generating={narration?.pending}
            onGenerationRetry={narration?.onRetry}
            onGenerate={
              narration?.onRequest
                ? async () => {
                    setAutoReadPage(index);
                    await narration.onRequest?.();
                  }
                : undefined
            }
            autoStart={autoReadPage === index}
            onFinished={handleNarrationFinished}
            onProgress={handleNarrationProgress}
          />
        ) : null}

        <GlassIconButton icon="home" label="메인으로" onPress={onHome} style={styles.home} />
      </View>

      {vocabOpen ? <StoryVocabSheet vocab={vocab} onClose={() => setVocabOpen(false)} /> : null}
      {overlay}
    </Stage>
  );
}
function StoryIllustration({
  imageUrl,
  pageNumber,
  streaming,
}: {
  imageUrl: string | null;
  pageNumber: number;
  streaming: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (imageUrl && !failed) {
    return (
      <Image
        source={{ uri: imageUrl }}
        accessibilityLabel={`${pageNumber}쪽 그림`}
        style={styles.illustration}
        contentFit="cover"
        transition={200}
        onError={() => setFailed(true)}
      />
    );
  }

  const waiting = streaming && !imageUrl;
  if (!waiting) {
    return (
      <Image
        source={require('@/assets/images/night-sky.webp')}
        accessibilityLabel="기본 밤하늘 그림"
        style={styles.illustration}
        contentFit="cover"
      />
    );
  }

  return (
    <View style={styles.skeleton}>
      <Text maxFontSizeMultiplier={1.2} style={[styles.skeletonText, { textAlign: 'center' }]}>
        그림을 그리는 중…
      </Text>
    </View>
  );
}
// 책 표지: 보라 500 → 800 세로 그라데이션
function Cover() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="story-cover" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={STAR.purple.c500} />
            <Stop offset="1" stopColor={STAR.purple.deep} />
          </LinearGradient>
        </Defs>
        <Rect
          width="100%"
          height="100%"
          rx={RADIUS.basket}
          ry={RADIUS.basket}
          fill="url(#story-cover)"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  vocabButton: {
    position: 'absolute',
    top: SCREEN.topBarY,
    left: SCREEN.homeButtonX - 104,
  },
  highlight: { backgroundColor: STAR.yellow.rim },
  completionActions: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: -12,
    marginTop: 8,
    marginBottom: 24,
  },
  completionHome: {
    flex: 1,
    height: 40,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: '#B2AEC5',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  completionHomeText: { fontFamily: FONT.pop, fontSize: 16, color: PAPER.ink },
  completionCommentary: { flex: 1, paddingHorizontal: 8 },
  header: {
    position: 'absolute',
    top: 14,
    left: SCREEN.safeX,
    right: 210,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  authorBadge: {
    maxWidth: 150,
    flexShrink: 0,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  authorText: {
    fontFamily: FONT.sansBold,
    fontSize: 13,
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  title: {
    ...TYPE.heading,
    flexShrink: 1,
    color: STAR.yellow.c300,
    textShadowColor: `${STAR.yellow.c300}55`,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 8,
  },
  // 책 펼침면: 보라 표지 위 종이 두 장 (왼쪽: 그림 · 오른쪽: 글)
  book: {
    position: 'absolute',
    left: 104,
    right: 104,
    top: 62,
    height: 274,
    padding: 8,
    flexDirection: 'row',
  },
  leaf: { flex: 1, backgroundColor: PAPER.fill },
  leftLeaf: {
    padding: 14,
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
    borderRightWidth: 1,
    borderRightColor: PAPER.edge,
  },
  turnFromRight: {
    left: '50%',
    right: 8,
    transformOrigin: 'left center',
  },
  turnFromLeft: {
    left: 8,
    right: '50%',
    transformOrigin: 'right center',
  },
  turnFace: {
    position: 'absolute',
    top: 8,
    bottom: 8,
    zIndex: 5,
    backgroundColor: PAPER.fill,
    backfaceVisibility: 'hidden',
    overflow: 'hidden',
    borderWidth: 0.5,
    borderColor: PAPER.edge,
  },
  rightLeaf: {
    paddingTop: 20,
    paddingHorizontal: 24,
    paddingBottom: 10,
    borderTopRightRadius: 12,
    borderBottomRightRadius: 12,
    borderTopLeftRadius: 2,
    borderBottomLeftRadius: 2,
  },
  illustration: { flex: 1, borderRadius: RADIUS.chip },
  skeleton: {
    flex: 1,
    borderRadius: RADIUS.chip,
    backgroundColor: PAPER.edge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonText: { ...TYPE.caption, color: PAPER_INK_2 },
  bodyScroll: { flex: 1 },
  body: { fontFamily: FONT.pop, fontSize: 21.5, lineHeight: 37.6, color: PAPER.ink },
  caret: { color: STAR.yellow.c500 },
  pageNo: {
    alignSelf: 'flex-end',
    fontFamily: FONT.sansBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    color: PAPER_INK_2,
  },
  error: {
    position: 'absolute',
    top: 312,
    left: 0,
    right: 0,
    textAlign: 'center',
    color: STAR.pink.c300,
  },
  pageButton: {
    position: 'absolute',
    top: 177,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previousButton: {
    left: 58,
  },
  nextButton: {
    right: 58,
  },
  rightArrow: {
    transform: [{ rotate: '180deg' }],
  },
  disabledButton: {
    opacity: 0.3,
  },
  pressedButton: {
    opacity: 0.7,
  },
  retryButton: {
    position: 'absolute',
    top: 359,
    alignSelf: 'center',
  },
  progressTrack: {
    position: 'absolute',
    top: 346,
    left: 287,
    right: 287,
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: STAR.yellow.c300,
  },
  home: { position: 'absolute', top: SCREEN.topBarY, left: SCREEN.homeButtonX },
});
