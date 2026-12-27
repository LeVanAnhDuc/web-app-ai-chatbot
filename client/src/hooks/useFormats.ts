import { useLocale } from 'next-intl';
import { formatsOf } from '@/libs/formats';

/** Numbers, sizes and dates as the language of the interface writes them. */
export const useFormats = () => formatsOf(useLocale());
