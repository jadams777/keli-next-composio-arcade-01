import 'next-auth';
import type { UserType } from './auth';

declare module 'next-auth' {
  interface User {
    id?: string;
    email?: string | null;
    preferredName?: string;
    type: UserType;
  }
}
