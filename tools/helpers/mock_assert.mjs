import realAssert from 'assert';

export const capturedAssertions = [];

const mockAssert = {
    deepEqual(actual, expected, message) {
        capturedAssertions.push({ type: 'deepEqual', actual, expected });
        realAssert.deepEqual(actual, expected, message);
    },
    equal(actual, expected, message) {
        capturedAssertions.push({ type: 'equal', actual, expected });
        realAssert.equal(actual, expected, message);
    },
    notEqual(actual, expected, message) {
        capturedAssertions.push({ type: 'notEqual', actual, expected });
        realAssert.notEqual(actual, expected, message);
    },
    ok(value, message) {
        capturedAssertions.push({ type: 'ok', value });
        realAssert.ok(value, message);
    },
    deepStrictEqual(actual, expected, message) {
        capturedAssertions.push({ type: 'deepStrictEqual', actual, expected });
        realAssert.deepStrictEqual(actual, expected, message);
    }
};

export default mockAssert;
