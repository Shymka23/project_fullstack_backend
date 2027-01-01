const parseNumber = (number, defaultValue) => {
    const isString = typeof number === "string";
    if (!isString) return defaultValue;
    
    const parsedNumber = parseInt(number);
    if (!Number.isSafeInteger(parsedNumber) || parsedNumber < 1) {
        return defaultValue;
    }

    return parsedNumber;
};

export default function parsePaginationParams(query) {
    const { page, perPage } = query;

    const parsedPage = parseNumber(page, 1);
    const parsedPerPage = parseNumber(perPage, 10);

    return {
        page: parsedPage,
        perPage: Math.min(100, parsedPerPage),
    };
};

