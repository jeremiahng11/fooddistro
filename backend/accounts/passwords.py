import secrets

# No look-alike characters (0/O, 1/l/I) so it can be read out or typed from a phone message.
_ALPHA = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ"
_DIGITS = "23456789"


def generate_password():
    """One-time password like 'Tkvm-4827-Hqzp': 14 chars, letters + digits, easy to read aloud."""
    word = lambda: secrets.choice(_ALPHA).upper() + "".join(secrets.choice(_ALPHA).lower() for _ in range(3))
    num = "".join(secrets.choice(_DIGITS) for _ in range(4))
    return f"{word()}-{num}-{word()}"
