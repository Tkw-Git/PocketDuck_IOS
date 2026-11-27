let resetting = false;

export function isResettingData() {
  return resetting;
}

export async function whileResettingData(reset: () => Promise<void>) {
  if (resetting) throw new Error('PocketDuck is already deleting data.');
  resetting = true;
  try {
    await reset();
  } finally {
    resetting = false;
  }
}
