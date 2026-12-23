import * as React from "react";
import { Suspense, lazy, useEffect } from "react";
import {
  Navigate,
  Routes,
  Route,
  useParams,
} from "react-router-dom";

import { MediaView } from './single/MediaView';
import { Events } from './events/Events';
import { Folders } from './folders/Folders';
import { Memories } from './memories/Memories';
import { Calendar } from './calendar/Calendar';
import { Videos } from './videos/Videos';
import { QuarkView } from './quark/QuarkView';
import { Settings } from './library/Settings';
import { useSearchStore } from './store/search-store';
import { useAppConfig } from "./config/useAppConfig";

const Map = lazy(() => import('./map').then(module => ({ default: module.Map })))
const People = lazy(() => import('./people/People').then(module => ({ default: module.People })))
const Albums = lazy(() => import('./albums/Albums').then(module => ({ default: module.Albums })))

const SearchRedirect = () => {
  const { term } = useParams()
  const search = useSearchStore(state => state.search)
  useEffect(() => {
    if (term) {
      search({ type: 'query', value: term })
    }
  }, [term])
  return <Navigate to="/events" replace />
}

const PageFallback = () => (
  <section className="tf-section">
    <div className="tf-banner">
      <h1>正在打开</h1>
    </div>
  </section>
)

export const AppRoutes = () => {
  const appConfig = useAppConfig();

  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/" element={<Navigate to="/events" replace />} />
        <Route path="/view/:id" element={<MediaView />} />
        <Route path="/share/:id" element={<MediaView />} />
        <Route path="/search/:term" element={<SearchRedirect />} />

        <Route path="/folders" element={<Folders />} />
        <Route path="/events" element={<Events />} />
        {!appConfig.pages?.disabled?.includes('map') && <Route path="/map" element={<Map />} />}
        <Route path="/albums" element={<Albums />} />
        <Route path="/albums/:id" element={<Albums />} />
        <Route path="/duplicates" element={<Albums />} />
        <Route path="/people" element={<People />} />
        <Route path="/people/pending" element={<People />} />
        <Route path="/people/:id" element={<People />} />
        <Route path="/memories" element={<Memories />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/videos" element={<Videos />} />
        <Route path="/quark" element={<Navigate to="/folders" replace />} />
        <Route path="/quark/view" element={<QuarkView />} />
        <Route path="/settings" element={<Settings />} />

        <Route path="*" element={<Navigate to="/events" replace />} />
      </Routes>
    </Suspense>
  )
}
