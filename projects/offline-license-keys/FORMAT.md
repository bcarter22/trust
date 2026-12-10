# Key format (version 1)

A key is three layers: a compact **payload**, an Ed25519 **signature** over it, and a
**text encoding** with a check character in every group.

```
key text  = groups of 5 characters joined by "-"
group     = 4 data characters + 1 check character (the last group: 1-4 data + 1 check)
data      = Crockford Base32 of (payload bytes || 64-byte signature)
signature = Ed25519(private key, payload bytes)
```

## 1. Payload bytes

All integers are unsigned, big-endian. Strings are printable ASCII (0x21-0x7E, so no spaces),
each written as a 1-byte length followed by its bytes.

| Field | Encoding | Limits |
|---|---|---|
| `v` | 1 byte | must be `1` |
| `product` | string | 1-64 characters |
| `features` | 1-byte count, then that many strings, **sorted** (code-unit order), no repeats | 0-32 features, each 1-32 characters |
| `issued` | 2 bytes: days since 2000-01-01 (UTC) | 1-65535, i.e. 2000-01-02 to 2179-06-06 |
| `expires` | 2 bytes: days since 2000-01-01; **0 = never expires** | if set, not before `issued` |
| `id` | string | 1-32 characters |

**Canonical:** each payload has exactly one encoding. The decoder re-encodes what it read and
refuses the key (`malformed`) unless the bytes are identical, so unsorted features, repeats,
impossible dates or trailing junk can't sneak through. After the payload come exactly 64 bytes of
signature; anything else is `malformed`.

The signature covers the payload bytes exactly as above. The version byte comes first, so a future
format can't be confused with this one.

## 2. Text encoding

**Alphabet:** Crockford Base32, `0123456789ABCDEFGHJKMNPQRSTVWXYZ` (no I, L, O, U).

**Bits:** the bytes are read as one bit string, most significant bit first, five bits per
character. The last character is padded with zero bits. A decoder refuses non-zero padding and
lengths that no byte string produces.

**Reading input:** case doesn't matter; `O` reads as `0`, `I` and `L` as `1`; spaces, tabs and
dashes are ignored and the groups are counted from the left. Any other character makes the input
`malformed`.

## 3. Check characters

Each group's characters are numbers 0-31, treated as elements of the finite field GF(32)
(polynomial x⁵ + x² + 1, where addition is XOR). For group number *g* (counting from 0):

```
s = (g + 1) mod 32
for each data value d:  s = 2·s + d
check = 2·s
```

A group is valid when running the same fold over all five characters (data and check) ends at 0.

**Why this catches every single substitution.** Changing the character at distance *k* from the
end of the group by a non-zero amount *e* changes the result by 2ᵏ·*e*. In a field, a product of
non-zero numbers is never zero, so the result is no longer 0.

**Why it catches every adjacent transposition.** Swapping neighbours *x* and *y* (at distances
*k*+1 and *k*) changes the result by 2ᵏ·(2 + 1)·(*x* − *y*). All three factors are non-zero when
*x* ≠ *y*, so again the result is not 0. This covers the check character too, because it takes
part in the fold like the others.

**Why the group number is mixed in.** Starting from *g* + 1 means a whole group pasted in the
wrong place usually fails too.

The check runs before any decoding or signature work. The first group that fails is reported as
`{ reason: 'typo', group: <1-based number> }`.

## 4. Verifying

1. Normalise the text and check every group → `malformed` or `typo`.
2. Decode the bytes and parse a canonical payload followed by 64 signature bytes → `malformed`.
3. Check the Ed25519 signature with the public key → `bad-signature`.
4. If a product was given, compare it → `wrong-product`.
5. If the key has `expires` and today (UTC, or the injected `now`) is after it → `expired`.
   A key is valid through its `expires` date.
