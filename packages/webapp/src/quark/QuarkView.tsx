import { Navigate, useSearchParams } from 'react-router-dom'
import { quarkStableId } from './quark-library'

export const QuarkView = () => {
  const [params] = useSearchParams()
  const fid = quarkStableId(params.get('fid') || '')
  if (!fid) {
    return <Navigate to="/folders" replace />
  }
  return <Navigate to={`/view/quark:${fid}`} replace />
}
