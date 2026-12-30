import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Runs the real migrations on an embedded PostgreSQL. This stub reproduces what
// Supabase provides, including its permissive default privileges on new tables.
const SUPABASE_STUB = `
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;

const ADMIN = "00000000-0000-0000-0000-000000000001";
const ALICE = "00000000-0000-0000-0000-000000000002";
const BOB = "00000000-0000-0000-0000-000000000003";
const SERIES_A = "00000000-0000-0000-0000-00000000000a";
const SERIES_B = "00000000-0000-0000-0000-00000000000b";

const TOKEN_A = "token-of-series-a";
const TOKEN_B = "token-of-series-b";

const DENIED = /permission denied/;
const RLS = /row-level security/;

let db: PGlite;

class Rollback extends Error {}

/** Runs `work` as a given user (null = signed out), then undoes its changes. */
async function as(userId: string | null, work: (tx: Transaction) => Promise<void>) {
  await db
    .transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
      await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
      await work(tx);
      throw new Rollback();
    })
    .catch((error) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

/** Runs one statement as a user and returns its rows. */
async function rowsAs(userId: string | null, sql: string) {
  let rows: unknown[] = [];
  await as(userId, async (tx) => {
    rows = (await tx.query(sql)).rows;
  });
  return rows;
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(SUPABASE_STUB);

  const dir = join(process.cwd(), "supabase/migrations");
  for (const file of readdirSync(dir).sort()) {
    await db.exec(readFileSync(join(dir, file), "utf8"));
  }

  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ADMIN}', 'admin@example.com', '{"first_name": "Admin"}'),
      ('${ALICE}', 'alice@example.com', '{"first_name": "  Alice "}'),
      ('${BOB}', 'bob@example.com', null);
    update public.profiles set is_admin = true where id = '${ADMIN}';
    insert into public.series (id, name, status) values
      ('${SERIES_A}', 'Series A', 'preparation'),
      ('${SERIES_B}', 'Series B', 'in_progress');
    insert into public.series_weekends (series_id, year) values
      ('${SERIES_A}', 2027), ('${SERIES_A}', 2028), ('${SERIES_B}', 2027);
    insert into public.series_participants (series_id, profile_id) values
      ('${SERIES_A}', '${ALICE}'), ('${SERIES_B}', '${BOB}');
    insert into public.series_invitations (series_id, token) values
      ('${SERIES_A}', '${TOKEN_A}'), ('${SERIES_B}', '${TOKEN_B}');
  `);
}, 30_000);

afterAll(() => db?.close());

describe("signed-out visitors", () => {
  it.each([
    "profiles",
    "series",
    "series_weekends",
    "series_participants",
    "series_invitations",
  ])(
    "cannot read %s",
    async (table) => {
      await expect(rowsAs(null, `select * from public.${table}`)).rejects.toThrow(DENIED);
    },
  );
});

describe("profiles", () => {
  it("are created on sign-up, with a trimmed or missing first name", async () => {
    const { rows } = await db.query(
      "select email, first_name, is_admin from public.profiles where id <> $1 order by email",
      [ADMIN],
    );
    expect(rows).toEqual([
      { email: "alice@example.com", first_name: "Alice", is_admin: false },
      { email: "bob@example.com", first_name: null, is_admin: false },
    ]);
  });

  it("follow email changes", async () => {
    await db.transaction(async (tx) => {
      await tx.query("update auth.users set email = 'new@example.com' where id = $1", [BOB]);
      const { rows } = await tx.query("select email from public.profiles where id = $1", [BOB]);
      expect(rows).toEqual([{ email: "new@example.com" }]);
      await tx.rollback();
    });
  });

  it("are visible to their owner only, and all of them to the admin", async () => {
    expect(await rowsAs(ALICE, "select id from public.profiles")).toEqual([{ id: ALICE }]);
    expect(await rowsAs(ADMIN, "select id from public.profiles")).toHaveLength(3);
  });

  it("let users change their own first name only", async () => {
    const update = "update public.profiles set first_name = 'Zoe' returning id";
    expect(await rowsAs(ALICE, update)).toEqual([{ id: ALICE }]);
    expect(await rowsAs(ADMIN, update)).toEqual([{ id: ADMIN }]);
  });

  it("reject a blank first name", async () => {
    await expect(rowsAs(ALICE, "update public.profiles set first_name = ' '")).rejects.toThrow(
      /check constraint/,
    );
  });

  it.each(["is_admin = true", "email = 'x@example.com'"])(
    "do not let users set %s",
    async (assignment) => {
      await expect(rowsAs(ALICE, `update public.profiles set ${assignment}`)).rejects.toThrow(
        DENIED,
      );
    },
  );

  it("allow a single admin", async () => {
    await expect(
      db.query("update public.profiles set is_admin = true where id = $1", [ALICE]),
    ).rejects.toThrow(/profiles_single_admin/);
  });
});

describe("series", () => {
  it("are visible to their participants only, and all of them to the admin", async () => {
    expect(await rowsAs(ALICE, "select id from public.series")).toEqual([{ id: SERIES_A }]);
    expect(await rowsAs(BOB, "select id from public.series")).toEqual([{ id: SERIES_B }]);
    expect(await rowsAs(ADMIN, "select id from public.series")).toHaveLength(2);
  });

  it("are created by the admin, in preparation", async () => {
    const insert = "insert into public.series (name) values ('New') returning status";
    expect(await rowsAs(ADMIN, insert)).toEqual([{ status: "preparation" }]);
    await expect(rowsAs(ALICE, insert)).rejects.toThrow(RLS);
  });

  it("are updated by the admin only", async () => {
    const update = "update public.series set name = 'Renamed' returning id";
    expect(await rowsAs(ADMIN, update)).toHaveLength(2);
    expect(await rowsAs(ALICE, update)).toEqual([]);
  });

  const setStatus = (seriesId: string, status: string) =>
    `update public.series set status = '${status}' where id = '${seriesId}' returning status`;

  it("are finished then reopened by the admin", async () => {
    await as(ADMIN, async (tx) => {
      for (const status of ["finished", "in_progress"]) {
        expect((await tx.query(setStatus(SERIES_B, status))).rows).toEqual([{ status }]);
      }
    });
    expect(await rowsAs(BOB, setStatus(SERIES_B, "finished"))).toEqual([]);
  });

  it.each([
    ["started without a draw", SERIES_A, "in_progress"],
    ["finished from preparation", SERIES_A, "finished"],
    ["brought back to preparation", SERIES_B, "preparation"],
  ])("cannot be %s, even by the admin", async (_label, seriesId, status) => {
    await expect(rowsAs(ADMIN, setStatus(seriesId, status))).rejects.toThrow(/not allowed/);
  });

  it("are started by a security definer function, as the draw will be", async () => {
    await db.transaction(async (tx) => {
      await tx.exec(`
        create function public.fake_draw() returns void language sql security definer
        set search_path = '' as
        $$ update public.series set status = 'in_progress' where id = '${SERIES_A}' $$;
        set local role authenticated;
      `);
      await tx.query("select public.fake_draw()");
      await tx.exec("reset role");
      const { rows } = await tx.query("select status from public.series where id = $1", [SERIES_A]);
      expect(rows).toEqual([{ status: "in_progress" }]);
      await tx.rollback();
    });
  });

  it("cannot be deleted, even by the admin", async () => {
    await expect(rowsAs(ADMIN, "delete from public.series")).rejects.toThrow(DENIED);
  });
});

describe("series weekends", () => {
  const addYear = (seriesId: string, year: number) =>
    `insert into public.series_weekends (series_id, year) values ('${seriesId}', ${year}) returning year`;
  const removeYears = (seriesId: string) =>
    `delete from public.series_weekends where series_id = '${seriesId}' returning year`;
  const setDates = (seriesId: string, startsOn: string, endsOn: string) =>
    `update public.series_weekends set starts_on = ${startsOn}, ends_on = ${endsOn}
     where series_id = '${seriesId}' and year = 2027 returning year`;

  it("are visible to participants of the series only", async () => {
    const select = "select series_id, year from public.series_weekends order by year";
    expect(await rowsAs(ALICE, select)).toEqual([
      { series_id: SERIES_A, year: 2027 },
      { series_id: SERIES_A, year: 2028 },
    ]);
    expect(await rowsAs(BOB, select)).toEqual([{ series_id: SERIES_B, year: 2027 }]);
  });

  it("are added and removed by the admin during preparation", async () => {
    expect(await rowsAs(ADMIN, addYear(SERIES_A, 2029))).toEqual([{ year: 2029 }]);
    expect(await rowsAs(ADMIN, removeYears(SERIES_A))).toHaveLength(2);
  });

  it("cannot be added or removed after preparation", async () => {
    await expect(rowsAs(ADMIN, addYear(SERIES_B, 2029))).rejects.toThrow(RLS);
    expect(await rowsAs(ADMIN, removeYears(SERIES_B))).toEqual([]);
  });

  it("cannot be changed by participants", async () => {
    await expect(rowsAs(ALICE, addYear(SERIES_A, 2029))).rejects.toThrow(RLS);
    expect(await rowsAs(ALICE, removeYears(SERIES_A))).toEqual([]);
    expect(await rowsAs(ALICE, setDates(SERIES_A, "'2027-06-04'", "'2027-06-06'"))).toEqual([]);
  });

  it("accept dates from the admin at any time, including after preparation", async () => {
    for (const seriesId of [SERIES_A, SERIES_B]) {
      expect(await rowsAs(ADMIN, setDates(seriesId, "'2027-06-04'", "'2027-06-06'"))).toEqual([
        { year: 2027 },
      ]);
    }
  });

  it("are unique per year", async () => {
    await expect(rowsAs(ADMIN, addYear(SERIES_A, 2027))).rejects.toThrow(/duplicate key/);
  });

  it.each([
    ["only one date", "'2027-06-04'", "null", /dates_together/],
    ["an end before the start", "'2027-06-06'", "'2027-06-04'", /dates_ordered/],
    ["a start in another year", "'2028-06-04'", "'2028-06-06'", /starts_in_year/],
  ])("reject %s", async (_label, startsOn, endsOn, constraint) => {
    await expect(rowsAs(ADMIN, setDates(SERIES_A, startsOn, endsOn))).rejects.toThrow(constraint);
  });
});

describe("series participants", () => {
  it("see their own participation only, and the admin sees all", async () => {
    const select = "select profile_id from public.series_participants";
    expect(await rowsAs(ALICE, select)).toEqual([{ profile_id: ALICE }]);
    expect(await rowsAs(ADMIN, select)).toHaveLength(2);
  });

  it.each([ALICE, ADMIN])("cannot be added directly by %s", async (userId) => {
    await expect(
      rowsAs(
        userId,
        `insert into public.series_participants (series_id, profile_id) values ('${SERIES_B}', '${ALICE}')`,
      ),
    ).rejects.toThrow(DENIED);
  });
});

describe("series invitations", () => {
  const create = (seriesId: string) =>
    `insert into public.series_invitations (series_id) values ('${seriesId}') returning token`;
  const disable = (seriesId: string) =>
    `delete from public.series_invitations where series_id = '${seriesId}' returning series_id`;

  it("are visible to the admin only", async () => {
    const select = "select token from public.series_invitations";
    expect(await rowsAs(ADMIN, select)).toHaveLength(2);
    expect(await rowsAs(ALICE, select)).toEqual([]);
  });

  it("are disabled then renewed with another token by the admin", async () => {
    await as(ADMIN, async (tx) => {
      expect((await tx.query(disable(SERIES_A))).rows).toHaveLength(1);
      const { rows } = await tx.query<{ token: string }>(create(SERIES_A));
      expect(rows[0].token).toMatch(/^[0-9a-f]{32}$/);
    });
  });

  it("cannot be created after preparation", async () => {
    await as(ADMIN, async (tx) => {
      await tx.query(disable(SERIES_B));
      await expect(tx.query(create(SERIES_B))).rejects.toThrow(RLS);
    });
  });

  it("cannot be managed by participants", async () => {
    expect(await rowsAs(ALICE, disable(SERIES_A))).toEqual([]);
    await expect(rowsAs(ALICE, create(SERIES_A))).rejects.toThrow(RLS);
  });

  it("never let anyone choose the token", async () => {
    await expect(
      rowsAs(
        ADMIN,
        `insert into public.series_invitations (series_id, token) values ('${SERIES_A}', 'easy')`,
      ),
    ).rejects.toThrow(DENIED);
  });

  it("reveal the series name to visitors holding a valid link only", async () => {
    const get = (token: string) => `select * from public.get_invitation('${token}')`;
    const invitation = { series_name: "Series A", already_joined: false };
    expect(await rowsAs(null, get(TOKEN_A))).toEqual([invitation]);
    expect(await rowsAs(BOB, get(TOKEN_A))).toEqual([invitation]);
    expect(await rowsAs(ALICE, get(TOKEN_A))).toEqual([{ ...invitation, already_joined: true }]);
    expect(await rowsAs(null, get("unknown"))).toEqual([]);
    // Series B is no longer in preparation.
    expect(await rowsAs(null, get(TOKEN_B))).toEqual([]);
  });
});

describe("joining a series", () => {
  const join = (token: string) => `select public.join_series('${token}') as joined`;

  it("adds the caller once, even when repeated", async () => {
    await as(BOB, async (tx) => {
      for (let i = 0; i < 2; i++) {
        expect((await tx.query(join(TOKEN_A))).rows).toEqual([{ joined: true }]);
      }
      const { rows } = await tx.query("select series_id from public.series_participants");
      expect(rows).toHaveLength(2);
    });
  });

  it.each(["unknown", TOKEN_B])("is refused with the invalid link %s", async (token) => {
    await as(ALICE, async (tx) => {
      expect((await tx.query(join(token))).rows).toEqual([{ joined: false }]);
      const { rows } = await tx.query("select series_id from public.series_participants");
      expect(rows).toEqual([{ series_id: SERIES_A }]);
    });
  });

  it("requires being signed in", async () => {
    await expect(rowsAs(null, join(TOKEN_A))).rejects.toThrow(DENIED);
  });
});

describe("sign-up", () => {
  const signUp = (metadata: object | null) =>
    db.transaction(async (tx) => {
      await tx.query(
        `insert into auth.users (id, email, raw_user_meta_data)
         values (gen_random_uuid(), 'carol@example.com', $1)`,
        [metadata],
      );
      const { rows } = await tx.query(
        "select 1 from public.profiles where email = 'carol@example.com'",
      );
      await tx.rollback();
      return rows.length;
    });

  it("is accepted with a valid invitation", async () => {
    expect(await signUp({ invitation_token: TOKEN_A })).toBe(1);
  });

  it.each([null, {}, { invitation_token: "unknown" }, { invitation_token: TOKEN_B }])(
    "is refused with %j",
    async (metadata) => {
      await expect(signUp(metadata)).rejects.toThrow(/valid invitation is required/);
    },
  );
});
