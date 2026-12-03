export async function sendLoginInviteEmail(input: { to: string; name: string; username: string }) {
  // TODO: wire up a real email provider (Resend, SMTP, etc.) once credentials are available.
  console.log(
    `[notify] would email ${input.to}: "${input.name}, your MSU Bookstore account (username: ${input.username}) is ready — log in to get started."`,
  );
}
