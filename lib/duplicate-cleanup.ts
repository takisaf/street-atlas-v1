import { drive } from "@/lib/google";

/**
 * One-time cleanup of extra photo copies the old photo job left in Drive (read Dec 12 2026).
 * Asaf chose to move only these 51 extra copies to Drive's trash, where they stay restorable for 30 days.
 * The first copy in each folder stays, and so does every other file (brussels-rhetorique's newer source.jpg,
 * single files, candidate.jpg, pick.*, cover.*). A file is trashed only if it still has the listed name and
 * still sits in the listed folder; anything else is skipped and reported. Once all are in the trash, each run
 * skips them in a second, so this can stay until a later change removes it.
 */
export const EXTRA_COPIES: { id: string; name: string; folderId: string }[] = [
  // waltham-forest-parklets
  { id: "1vQhKnDMCM2aTFhm4QtW4HTajLCiDK5d4", name: "credit.txt", folderId: "14v6Mk5vWrFOkB0VczPfl32zag3IoijLt" },
  { id: "1MbQX36rBJqEomMFV3TaRNLo6WGq4QUxS", name: "credit.txt", folderId: "14v6Mk5vWrFOkB0VczPfl32zag3IoijLt" },
  { id: "1U0fid87avfdC8M85Shveeq-N4bJO3B8x", name: "source.webp", folderId: "14v6Mk5vWrFOkB0VczPfl32zag3IoijLt" },
  { id: "1Ldp2EzYdpbK-ZM5ThnfIHbUzFwoTVJRs", name: "source.webp", folderId: "14v6Mk5vWrFOkB0VczPfl32zag3IoijLt" },
  // valencia-la-petxina
  { id: "1m6HUDjw8TzGcq3N4574VDyGqAwXiM3MG", name: "credit.txt", folderId: "17EF93flfWMFw7I9K8mi9xjT6AG5F49Gh" },
  { id: "1vH08bkw9z0FvssJ__KJCI6RS2QeYZsjC", name: "credit.txt", folderId: "17EF93flfWMFw7I9K8mi9xjT6AG5F49Gh" },
  { id: "1n_R-O6voVn7VnLzOTiBLo7hfuqLjLHE5", name: "credit.txt", folderId: "17EF93flfWMFw7I9K8mi9xjT6AG5F49Gh" },
  { id: "1NQDzo35G5s8EuZOEeiML1XP2TPyT0hVl", name: "source.jpg", folderId: "17EF93flfWMFw7I9K8mi9xjT6AG5F49Gh" },
  { id: "1SnKBU2cSeAgHSWObRMlvrE9j-hOocH2V", name: "source.jpg", folderId: "17EF93flfWMFw7I9K8mi9xjT6AG5F49Gh" },
  { id: "1hDMJEZP1WY_5xsedSxx_5hQI4TogjiZ_", name: "source.jpg", folderId: "17EF93flfWMFw7I9K8mi9xjT6AG5F49Gh" },
  // sf-quick-build
  { id: "1ngATSWh0NMQAGhA0T30BILpTCyETQaL0", name: "credit.txt", folderId: "1BFresNb8gnr5LsHGsU6dYN6OYF6qZyYj" },
  { id: "1GgKU0OsgnRM4cWEA-nHEujUzxueBEiL5", name: "credit.txt", folderId: "1BFresNb8gnr5LsHGsU6dYN6OYF6qZyYj" },
  { id: "1U2vqyaI1obSk6Xi75fbPBtOBC4o14boR", name: "credit.txt", folderId: "1BFresNb8gnr5LsHGsU6dYN6OYF6qZyYj" },
  { id: "1vfz5E2p5RFsHTMtoMKqtjNnSvj-h65uI", name: "source.jpg", folderId: "1BFresNb8gnr5LsHGsU6dYN6OYF6qZyYj" },
  { id: "14sXNiYIZeuZzI_ZaCApG9OHlVSWsdks1", name: "source.jpg", folderId: "1BFresNb8gnr5LsHGsU6dYN6OYF6qZyYj" },
  { id: "1Z--LbJKtlbZ-qt76lHKWAFa_98lEKuEs", name: "source.jpg", folderId: "1BFresNb8gnr5LsHGsU6dYN6OYF6qZyYj" },
  // philly-loading-zones
  { id: "1lcGW1vLLol_9dTQmzc--PHFF9poso5XM", name: "credit.txt", folderId: "1CinHKDD61R3Bwia3fLNYHWoK8JLWMQbL" },
  { id: "1oD32IXhaFGAcIzLZlbrj38tKhvmwHhVn", name: "credit.txt", folderId: "1CinHKDD61R3Bwia3fLNYHWoK8JLWMQbL" },
  { id: "1uqY__MagXWwCNiAep1lR9YdBG6Nnqna9", name: "credit.txt", folderId: "1CinHKDD61R3Bwia3fLNYHWoK8JLWMQbL" },
  { id: "14m-xoWNYO3JE6r7VepveqqeamJjfzPOi", name: "source.jpg", folderId: "1CinHKDD61R3Bwia3fLNYHWoK8JLWMQbL" },
  { id: "1GKmdMOnK729XmgA1bXNiqJlhPhv3nh_g", name: "source.jpg", folderId: "1CinHKDD61R3Bwia3fLNYHWoK8JLWMQbL" },
  { id: "1WajBVb9l5BVHensrL-TS0SmLd5FulnHv", name: "source.jpg", folderId: "1CinHKDD61R3Bwia3fLNYHWoK8JLWMQbL" },
  // valencia-school-gates
  { id: "130dQQTHcEYSLui4PGvhsuGYvSScRIEay", name: "credit.txt", folderId: "1RI6KmcEZvwj7UEHYcakr7DBB9qEL0mPI" },
  { id: "1fmNykkZBl1JN4vCAQ7CMd_SWuQiZ1j9f", name: "credit.txt", folderId: "1RI6KmcEZvwj7UEHYcakr7DBB9qEL0mPI" },
  { id: "1MUY2GCZlXlVKo1o231iiCP1aIVtlqfFF", name: "source.jpg", folderId: "1RI6KmcEZvwj7UEHYcakr7DBB9qEL0mPI" },
  { id: "1W8lok-6dpiVWwSYDRyi_R91G7mNqHqXy", name: "source.jpg", folderId: "1RI6KmcEZvwj7UEHYcakr7DBB9qEL0mPI" },
  // brussels-rhetorique
  { id: "1apDH98R5_37hs73RU3h-2uaOppjI4VBi", name: "credit.txt", folderId: "1S_tQaayQHQM9HgIVU-BeuhjiSn9f9pMW" },
  { id: "1kErGDci0XoOVe4BSHFEgU8j7kaWvWk-U", name: "credit.txt", folderId: "1S_tQaayQHQM9HgIVU-BeuhjiSn9f9pMW" },
  { id: "1o39ytTOlaJBnbq6TBIFdy0s5zxb_h7BS", name: "credit.txt", folderId: "1S_tQaayQHQM9HgIVU-BeuhjiSn9f9pMW" },
  { id: "1tseG9319VzAbYUWpxG79nXwNlnJHp8Xx", name: "source.jpg", folderId: "1S_tQaayQHQM9HgIVU-BeuhjiSn9f9pMW" },
  { id: "17VcIDVyeXtDZqSi_8hq4jrRPD8AA75H7", name: "source.jpg", folderId: "1S_tQaayQHQM9HgIVU-BeuhjiSn9f9pMW" },
  // philly-university-city
  { id: "1DWFXMPFeLlHzWRFi7emOLPW0_Xsdcbf_", name: "credit.txt", folderId: "1Set3AmmUiMm-rIdd_WVq_WXZB_5JRHkX" },
  { id: "1bzJisVE78_2mjP-s6m0G-EgKp-rk2fGC", name: "credit.txt", folderId: "1Set3AmmUiMm-rIdd_WVq_WXZB_5JRHkX" },
  { id: "1QI1LQWeOIpHyFLVpKGI33a3vrYcM6f1L", name: "credit.txt", folderId: "1Set3AmmUiMm-rIdd_WVq_WXZB_5JRHkX" },
  { id: "1J7-qk8f6z5FE7kOUmuOEvalgypvn92hI", name: "source.jpg", folderId: "1Set3AmmUiMm-rIdd_WVq_WXZB_5JRHkX" },
  { id: "1jMYMebCV1asD08GSD9vUXDw_05wkrNIS", name: "source.jpg", folderId: "1Set3AmmUiMm-rIdd_WVq_WXZB_5JRHkX" },
  { id: "1FejbxX-3Tkm5VDUgLLgIeb43H0mW3rsz", name: "source.jpg", folderId: "1Set3AmmUiMm-rIdd_WVq_WXZB_5JRHkX" },
  // seattle-pike-place
  { id: "1utY8EefyqeO9BP3SMOKeWln8Z6O-8CXB", name: "credit.txt", folderId: "1Z3IyqOJfhyqiaJ1_9Ccj5gFabVjzox25" },
  { id: "13uGwQ2UM6V-Mbnq3jpAlsdRTKJwNxdfg", name: "credit.txt", folderId: "1Z3IyqOJfhyqiaJ1_9Ccj5gFabVjzox25" },
  { id: "1DIXIZj3aJb1uVvMcvL2tbqY0-lMzgOGc", name: "credit.txt", folderId: "1Z3IyqOJfhyqiaJ1_9Ccj5gFabVjzox25" },
  { id: "1zhzleq72Tgn5oTPFQNhngYbMmEopDdVE", name: "source.jpg", folderId: "1Z3IyqOJfhyqiaJ1_9Ccj5gFabVjzox25" },
  { id: "16w_nAfX12rdpqOMRjUt6lXz-_ZqOKrIx", name: "source.jpg", folderId: "1Z3IyqOJfhyqiaJ1_9Ccj5gFabVjzox25" },
  { id: "1fWM1rRaUdpzMDTr2LfMVDmBomvU3krNJ", name: "source.jpg", folderId: "1Z3IyqOJfhyqiaJ1_9Ccj5gFabVjzox25" },
  // ealing-pitshanger
  { id: "1Ks-o2tFWnGY4oVsbnUG_vJCMohhOeOdY", name: "credit.txt", folderId: "1ctd4gPPXMdPcx3i6yTrDCGPK6Envxnmi" },
  { id: "1x7bPh2T8xHqTVvp-GDdGvDZOjp_dm2sQ", name: "credit.txt", folderId: "1ctd4gPPXMdPcx3i6yTrDCGPK6Envxnmi" },
  { id: "1PLHHbg_RMlKM4X94y_mjPmOwDAzX-qcZ", name: "source.jpg", folderId: "1ctd4gPPXMdPcx3i6yTrDCGPK6Envxnmi" },
  { id: "1CZWaGBK50Z84fp-KIMA00ScZ3K5u8DFu", name: "source.jpg", folderId: "1ctd4gPPXMdPcx3i6yTrDCGPK6Envxnmi" },
  // montreal-plateau-school
  { id: "1lQq7Zk6z9wj9H5Msgiwq0LkO22kAdbW9", name: "credit.txt", folderId: "1wY6oZiKH4eBRfubCB7Y6als0GTQRcTap" },
  { id: "1IzL5fDV-REHJz96EBhwQFQB0pJZkQIAm", name: "credit.txt", folderId: "1wY6oZiKH4eBRfubCB7Y6als0GTQRcTap" },
  { id: "1L3eCbsUBRSLg8EJ-MmeBWnrVuNwKswRW", name: "source.jpg", folderId: "1wY6oZiKH4eBRfubCB7Y6als0GTQRcTap" },
  { id: "1kuCMJ0IdG7pZT3ZNbfHPkTqLD1INGKZo", name: "source.jpg", folderId: "1wY6oZiKH4eBRfubCB7Y6als0GTQRcTap" },
];

export async function trashExtraCopies(): Promise<{ trashed: number; alreadyGone: number; skipped: string[] }> {
  let trashed = 0;
  let alreadyGone = 0;
  const skipped: string[] = [];
  const one = async (f: (typeof EXTRA_COPIES)[number]) => {
    try {
      const { data } = await drive().files.get({ fileId: f.id, fields: "id,name,parents,trashed" });
      if (data.trashed) { alreadyGone++; return; }
      if (data.name !== f.name || !(data.parents ?? []).includes(f.folderId)) {
        skipped.push(`${f.id}: name or folder changed`);
        return;
      }
      await drive().files.update({ fileId: f.id, requestBody: { trashed: true }, fields: "id" });
      trashed++;
    } catch (e: any) {
      if (e?.code === 404 || e?.status === 404) { alreadyGone++; return; }
      skipped.push(`${f.id}: ${String(e?.message ?? e).slice(0, 60)}`);
    }
  };
  // 8 at a time, to stay quick without crowding Drive's rate limit
  for (let i = 0; i < EXTRA_COPIES.length; i += 8) await Promise.all(EXTRA_COPIES.slice(i, i + 8).map(one));
  return { trashed, alreadyGone, skipped };
}
