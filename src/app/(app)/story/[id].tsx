import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useOfflineStorySync } from '@/features/offline/hooks/use-offline-story-sync';
import { isNumericStoryId, isValidStoryId } from '@/features/story/api/story-api';
import StoryFrameScreen from '@/features/story/components/story-frame-screen';
import { useStory } from '@/features/story/hooks/use-story';
import { useStoryNarration } from '@/features/story/hooks/use-story-narration';
import { useGenerationStore } from '@/features/story/store/generation-store';

export default function StoryRoute() {
  const { id: rawId, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const id = isValidStoryId(rawId) ? rawId : null;

  // 만드는 중에 열린 화면은 나갈 때까지 live 로 둬요. ("다시 만들기" 로 storyId 가 비는 순간
  // 저장된 동화 분기로 바뀌어 방금 실패한 id 를 요청하지 않게)
  const [openedLive] = useState(
    () =>
      from !== 'bookshelf' &&
      from !== 'travel' &&
      id != null &&
      useGenerationStore.getState().storyId === id,
  );
  // 이 동화를 만들고 있을 때만 생성 상태를 구독해요. (저장된 동화를 볼 때 글자마다 리렌더되지 않게)
  const live = useGenerationStore(
    useShallow((s) =>
      openedLive || (from !== 'bookshelf' && from !== 'travel' && id != null && s.storyId === id)
        ? {
            status: s.status,
            meta: s.meta,
            pages: s.pages,
            totalPages: s.totalPages,
            error: s.error,
            fillingImages: s.fillingImages,
          }
        : null,
    ),
  );
  const retry = useGenerationStore((s) => s.retry);
  const reset = useGenerationStore((s) => s.reset);
  const saved = useStory((live && live.status !== 'done') || !id ? null : id);
  // 여행·출처 없는 진입에서는 기존 음성만 재생해요. 소유권은 서버에서도 검증해야 해요.
  const canGenerate = from !== 'travel' && (from === 'bookshelf' || openedLive);
  const narration = useStoryNarration(isNumericStoryId(id) ? id : null, saved.data, canGenerate);
  // 온라인에서 연 동화와 확인된 음성은 오프라인 책장에서 읽을 수 있게 기기에 저장해요.
  useOfflineStorySync(saved.data, narration.pages);

  if (live) {
    const failed = live.status === 'error';
    return (
      <StoryFrameScreen
        title={live.meta?.title ?? null}
        authorName={saved.data?.authorName}
        vocab={saved.data?.vocab}
        pages={narration.pages ?? live.pages}
        narration={narration}
        totalPages={live.totalPages}
        streaming={!failed && live.status !== 'done'}
        drawing={live.fillingImages}
        error={failed ? live.error : null}
        onCommentary={
          live.status === 'done' && id
            ? () =>
                router.push({
                  pathname: '/commentary/[fairytaleId]',
                  params: { fairytaleId: id },
                })
            : undefined
        }
        onRetry={
          failed
            ? () => {
                retry();
                router.replace('/make/generating');
              }
            : undefined
        }
        // 메인으로 나가면 만들던 스트림도 끊어요. (만드는 중 화면의 "메인으로" 와 같게)
        onHome={() => {
          reset();
          router.dismissTo('/');
        }}
      />
    );
  }

  const failed = !id || saved.isError;
  return (
    <StoryFrameScreen
      title={failed ? '동화를 열지 못했어요' : (saved.data?.title ?? null)}
      authorName={saved.data?.authorName}
      vocab={saved.data?.vocab}
      pages={narration.pages ?? saved.data?.pages ?? []}
      narration={narration}
      totalPages={saved.data?.pages.length ?? 0}
      streaming={false}
      error={id ? (saved.error?.message ?? null) : '동화를 찾을 수 없어요'}
      onRetry={id && saved.isError ? () => void saved.refetch() : undefined}
      retryLabel={saved.isFetching ? '불러오는 중' : '다시 불러오기'}
      retrying={saved.isFetching}
      onCommentary={
        id && saved.data
          ? () =>
              router.push({
                pathname: '/commentary/[fairytaleId]',
                params: { fairytaleId: id },
              })
          : undefined
      }
      onHome={() => router.dismissTo('/')}
    />
  );
}
