import { signup } from "../actions";
import { AuthForm } from "../auth-form";

export const metadata = { title: "Create account · AI Skin Analysis" };

export default function SignupPage() {
  return <AuthForm mode="signup" action={signup} />;
}
