import { Link } from 'react-router-dom'
import { Empty } from '../components/ui'
import { useI18n } from '../lib/i18n'

export default function NotFound() {
  const { t } = useI18n()
  return <Empty action={<Link to="/" className="btn-primary">{t('nav.home')}</Link>}>{t('common.notFound')}</Empty>
}
