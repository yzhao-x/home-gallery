import * as React from "react";
import { useState, useEffect, useMemo, useRef } from "react";
import {
  useParams,
  useLocation,
  useNavigate
} from "react-router-dom";
import Hammer from 'hammerjs';
import { useHotkeys } from 'react-hotkeys-hook';
import Logger from '@home-gallery/logger'

import { useEntryStore } from "../store/entry-store";
import useListLocation from '../utils/useListLocation';

import { MediaViewUnknownType } from './MediaViewUnknownType';
import { MediaViewImage } from './MediaViewImage';
import { MediaViewVideo } from './MediaViewVideo';
import { Zoomable } from "./Zoomable";
import { SingleTagDialogProvider } from "../dialog/tag-dialog-provider";
import { useMediaViewHotkeys } from "./useMediaViewHotkeys";
import { useUiStore } from "../tonfotos/ui-store";
import { fileFromKey, useLibraryStore } from "../library/library-store";
import { isQuarkEntry } from "../quark/quark-library";
import { removeLibraryFile } from "../duplicates/Duplicates";
import { toggleFavorite } from "../albums/album-actions";
import { useSearchStore } from "../store/search-store";
import { FileInfo } from "../tonfotos/FileInfo";
import { BoxArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon, FullscreenIcon, HeartFillIcon, HeartIcon, InfoSquareIcon, PlayCircleIcon, StopCircleIcon } from "../tonfotos/icons";

const log = Logger('MediaView')

const encodeUrl = (url: string) => url.replace(/[\/]/g, char => encodeURIComponent(char))

const SLIDE_MS = 4000
const IDLE_MS = 2000

export const MediaView = () => {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const listLocation = useListLocation();

  const filtered = useEntryStore(state => state.entries);
  const id2Entries = useEntryStore(state => state.id2Entries);
  const viewList = useUiStore(state => state.viewList);
  const viewKeys = useUiStore(state => state.viewKeys);
  const selectedKey = useUiStore(state => state.selectedKey);
  const infoOpen = useUiStore(state => state.infoOpen);
  const setInfoOpen = useUiStore(state => state.setInfoOpen);
  const select = useUiStore(state => state.select);
  const selectItem = useUiStore(state => state.selectItem);
  const favorites = useLibraryStore(state => state.favorites);
  const search = useSearchStore(state => state.search);

  const [slideshow, setSlideshow] = useState(!!location.state?.slideshow)
  const [moving, setMoving] = useState(true)
  const [zoomFactor, setZoomFactor] = useState(1)
  const idleTimer = useRef<ReturnType<typeof setTimeout>>()
  const lastIndex = useRef(-1)

  const [hotkeys, hotkeyToAction] = useMediaViewHotkeys();

  const cursors = useMemo(() => {
    const rows = viewList.map((entryId, i) => ({ key: viewKeys[i] || entryId, entry: id2Entries[entryId] })).filter(row => row.entry)
    return id && rows.some(row => row.entry.id.startsWith(id)) ? rows : filtered.map(entry => ({ key: entry.id, entry }))
  }, [viewList, viewKeys, id2Entries, filtered, id])

  const index = useMemo(() => {
    if (selectedKey) {
      const at = cursors.findIndex(row => row.key === selectedKey)
      if (at >= 0 && (!id || cursors[at].entry.id.startsWith(id))) {
        return at
      }
    }
    return cursors.findIndex(row => row.entry.id.startsWith(id || '\u0000'))
  }, [cursors, selectedKey, id])
  const entries = cursors.map(row => row.entry)
  const current = entries[index];
  const prev = entries[index - 1];
  const next = entries[index + 1];

  const isImage = current && (current.type === 'image' || current.type === 'rawImage');
  const isVideo = current && (current.type === 'video')
  const isUnknown = !current || (['image', 'rawImage', 'video'].indexOf(current.type) < 0)
  const key = current ? `${current.id}:${cursors[index]?.key || ''}` : 'missing'

  useEffect(() => {
    if (current) {
      const key = cursors[index]?.key
      if (key) {
        selectItem(key, current.id)
      } else {
        select(current.id)
      }
      lastIndex.current = index
    }
  }, [current?.id, index])

  const viewEntry = (i: number) => {
    const row = cursors[i]
    if (!row) {
      return
    }
    selectItem(row.key, row.entry.id)
    navigate(`/view/${row.entry.shortId}`, { state: { listLocation }, replace: true });
  }

  useEffect(() => {
    if (!slideshow || index < 0) {
      return
    }
    if (index >= entries.length - 1) {
      setSlideshow(false)
      return
    }
    const timer = setTimeout(() => viewEntry(index + 1), SLIDE_MS)
    return () => clearTimeout(timer)
  }, [slideshow, index])

  const wake = () => {
    setMoving(true)
    clearTimeout(idleTimer.current)
    idleTimer.current = setTimeout(() => setMoving(false), IDLE_MS)
  }
  useEffect(() => {
    wake()
    return () => clearTimeout(idleTimer.current)
  }, [])

  const toList = () => {
    navigate(`${listLocation.pathname}${listLocation.search ? encodeUrl(listLocation.search) : ''}`, { state: { id: current?.id, key: cursors[index]?.key } });
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen()
    } else {
      document.documentElement.requestFullscreen?.()
    }
  }

  const dispatch = (action: any) => {
    const { type } = action
    const prevNextMatch = type.match(/(prev|next)(-(\d+))?/)
    if (type === 'index') {
      viewEntry(Math.min(entries.length - 1, Math.max(0, action.index)))
    } else if (prevNextMatch && entries.length) {
      const offset = prevNextMatch[3] ? +prevNextMatch[3] : 1
      const negate = prevNextMatch[1] == 'prev' ? -1 : 1
      viewEntry(Math.min(entries.length - 1, Math.max(0, index + (negate * offset))))
    } else if (type === 'toggleDetails') {
      setInfoOpen(!infoOpen)
    } else if (type == 'first' && entries.length) {
      viewEntry(0)
    } else if (type == 'last' && entries.length) {
      viewEntry(entries.length - 1)
    } else if (type == 'list') {
      toList()
    } else if (type == 'slideshow') {
      setSlideshow(value => !value)
    } else if (type == 'map' && current?.latitude && current?.longitude) {
      navigate('/map')
    }
  }

  const onSwipe = (ev) => {
    if (ev.direction === Hammer.DIRECTION_LEFT) {
      dispatch({type: 'next'})
    } else if (ev.direction === Hammer.DIRECTION_RIGHT) {
      dispatch({type: 'prev'})
    } else if (ev.direction === Hammer.DIRECTION_DOWN || ev.direction === Hammer.DIRECTION_UP) {
      dispatch({type: 'list'})
    }
  }

  useEffect(() => {
    if (!listLocation.pathname?.startsWith('/duplicates')) {
      return
    }
    const onKey = async (event: KeyboardEvent) => {
      if (event.key !== 'Delete') {
        return
      }
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]')) {
        return
      }
      const row = cursors[index]
      const file = fileFromKey(row?.entry, row?.key)
      if (!row || !file) {
        return
      }
      event.preventDefault()
      const ok = await removeLibraryFile(row.entry, file)
      if (!ok) {
        return
      }
      const state = useUiStore.getState()
      const at = state.viewKeys.indexOf(row.key)
      const nextKeys = at >= 0 ? state.viewKeys.filter((_, i) => i !== at) : state.viewKeys
      const nextIds = at >= 0 ? state.viewList.filter((_, i) => i !== at) : state.viewList
      state.setViewKeys(nextKeys)
      state.setViewList(nextIds)
      const remaining = cursors.filter(item => item.key !== row.key)
      const next = remaining[Math.min(index, remaining.length - 1)]
      if (!next) {
        navigate(`${listLocation.pathname}${listLocation.search || ''}`)
        return
      }
      state.selectItem(next.key, next.entry.id)
      navigate(`/view/${next.entry.shortId}`, { state: { listLocation }, replace: true })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cursors, index, listLocation, navigate])

  useHotkeys(hotkeys, (ev, handler) => {
    const handlerKey = (handler.ctrl ? 'ctrl+' : '') + (handler.shift ? 'shift+' : '') + (handler.alt ? 'alt+' : '') + (handler.keys || []).join('+')
    const action = hotkeyToAction[handlerKey]
    if (!action) {
      log.warn(`Hotkey action of ${handlerKey} not found`)
      return
    }
    dispatch({type: action})
    ev.preventDefault()
  }, [index, entries, infoOpen])

  useEffect(() => {
    if (index >= 0 || !entries.length) {
      return
    }
    if (lastIndex.current >= 0) {
      viewEntry(Math.min(entries.length - 1, lastIndex.current))
    }
  }, [index, entries])

  const favorite = current && favorites.includes(current.id)
  const caption = current?.caption || current?.title || (isQuarkEntry(current) ? current?.files?.[0]?.filename?.split('/').pop() : '')

  return (
    <SingleTagDialogProvider>
      <div className="tf-view" data-wide={infoOpen ? undefined : ''} onMouseMove={wake}>
        <div className="tf-view-media">
          {isImage &&
            <Zoomable key={key} childWidth={current.width} childHeight={current.height} onSwipe={onSwipe} onZoom={setZoomFactor}>
              <MediaViewImage key={key} media={current} next={next} prev={prev} showAnnotations={false} zoomFactor={zoomFactor}/>
            </Zoomable>
          }
          {isVideo &&
            <MediaViewVideo key={key} media={current} next={next} prev={prev} dispatch={dispatch}/>
          }
          {isUnknown &&
            <MediaViewUnknownType key={key} media={current} next={next} prev={prev}/>
          }
        </div>
        <div className="tf-view-hdr" data-move={moving ? '' : undefined}>
          <div className="tf-view-group">
            <button type="button" className="tf-hdr-btn tf-has-tip" onClick={toList}><BoxArrowLeftIcon /><span className="tf-tip">返回照片流</span></button>
            <button type="button" className="tf-hdr-btn tf-has-tip" onClick={toggleFullscreen}><FullscreenIcon /><span className="tf-tip">全屏</span></button>
          </div>
          <div className="tf-view-group">
            <button type="button" className="tf-hdr-btn tf-has-tip" data-active={infoOpen ? '' : undefined} onClick={() => setInfoOpen(!infoOpen)}><InfoSquareIcon /><span className="tf-tip">文件信息</span></button>
            <button type="button" className="tf-hdr-btn tf-has-tip" disabled={!current} onClick={() => current && toggleFavorite(current.id)}>{favorite ? <HeartFillIcon /> : <HeartIcon />}<span className="tf-tip">{favorite ? '取消收藏' : '收藏'}</span></button>
            <button type="button" className="tf-hdr-btn tf-has-tip" data-active={slideshow ? '' : undefined} onClick={() => setSlideshow(value => !value)}>{slideshow ? <StopCircleIcon /> : <PlayCircleIcon />}<span className="tf-tip">{slideshow ? '停止幻灯片' : '幻灯片'}</span></button>
            <button type="button" className="tf-hdr-btn tf-has-tip" disabled={!current} onClick={() => { if (!current) return; search({ type: 'similar', value: current.id }); navigate('/events') }}><span className="tf-tip">找相似照片</span>相似</button>
          </div>
        </div>
        {prev && <button type="button" className="tf-arrow tf-arrow-left" data-move={moving ? '' : undefined} onClick={() => dispatch({ type: 'prev' })}><ChevronLeftIcon /></button>}
        {next && <button type="button" className="tf-arrow tf-arrow-right" data-move={moving ? '' : undefined} onClick={() => dispatch({ type: 'next' })}><ChevronRightIcon /></button>}
        {caption && <div className="tf-photo-title">{caption}</div>}
      </div>
      {infoOpen && current && <FileInfo entryId={current.id} />}
    </SingleTagDialogProvider>
  )
}
