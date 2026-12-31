def normalize_product_name(name: str) -> str:
    """
    Trims the name and turns every run of whitespace inside it into a single space.
    """
    return " ".join(name.split())
