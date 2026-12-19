import { StaffLogin } from '@airtribe/ui/login';
import { api, setSession } from '../api.js';

export const Login = () => <StaffLogin title="Restaurant admin" session={{ api, setSession }} />;
