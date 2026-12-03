export function formatUserName(firstName: string, lastName: string) {
  return [firstName, lastName].filter(Boolean).join(' ');
}

export function splitUserName(fullName: string) {
  const [firstName, ...lastName] = fullName.trim().split(/\s+/);

  return { firstName, lastName: lastName.join(' ') };
}
