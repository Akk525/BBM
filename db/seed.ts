// Local + test seed data. Identity seed (admin member + burner wallet) lands
// in issue #18.
async function seed(): Promise<void> {
  console.log("Nothing to seed yet.");
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
