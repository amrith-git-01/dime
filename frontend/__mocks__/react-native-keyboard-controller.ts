// keyboard-controller is a native module: suites that load the UI barrel (SearchSheet) get the library's own jest mock.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the library ships its mock as plain JS
module.exports = require("react-native-keyboard-controller/jest");
