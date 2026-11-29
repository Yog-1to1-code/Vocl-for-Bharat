#!/usr/bin/env node
/**
 * Curates a high-signal, voice-friendly DSA drill set from the offline
 * data/leetcode_all_problems.json catalog, merges it with all existing
 * hand-crafted drills in shared/problems.json (preserving featured ordering
 * and all System Design, DevOps, and CS Fundamentals drills), validates the
 * full catalog, and syncs to android/app/src/main/assets/problems.json.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const LEETCODE_RAW_PATH = path.join(ROOT_DIR, 'data', 'leetcode_all_problems.json');
const SHARED_PROBLEMS_PATH = path.join(ROOT_DIR, 'shared', 'problems.json');
const ANDROID_ASSETS_PATH = path.join(
  ROOT_DIR,
  'android',
  'app',
  'src',
  'main',
  'assets',
  'problems.json'
);

/**
 * 80 hand-curated, free, voice-friendly DSA interview classics covering all
 * 15 core interview patterns. Verified against data/leetcode_all_problems.json
 * (paidOnly === false) at build time.
 */
const CURATED_LEETCODE_SPECS = [
  // ======================== 1. ARRAYS & HASHING (8) ========================
  {
    slug: 'two-sum',
    estimatedMinutes: 7,
    tags: ['Arrays', 'HashMap'],
    prompt:
      'Given an array of integers and a target integer, return the indices of the two numbers that add up to the target. You cannot use the same element twice. Walk me through how you avoid an O(N squared) nested loop.',
    constraints: [
      '2 <= nums.length <= 10^5',
      '-10^9 <= nums[i], target <= 10^9',
      'Exactly one valid pair exists; target O(N) time and O(N) space',
    ],
    optimalComplexity: 'O(N) time, O(N) space (Single-Pass HashMap)',
    expectedEdgeCases: [
      'Duplicate values forming the target (e.g. [3, 3] with target 6)',
      'Negative numbers and zero in the array',
      'Using the same index twice if pre-populating the map carelessly',
      'Very large integer values near 32-bit bounds',
    ],
    socraticHints: [
      'As you scan each number x, what exact partner value do you need to have seen earlier?',
      'How can you check whether target minus x already appeared in O(1) average time?',
      'Store value to index in a HashMap as you iterate; check for target - nums[i] before inserting nums[i] so you never pair an index with itself.',
    ],
  },
  {
    slug: 'group-anagrams',
    estimatedMinutes: 9,
    tags: ['Strings', 'HashMap', 'Arrays'],
    prompt:
      'Given an array of lowercase English strings, group all strings that are anagrams of each other together. Compare sorting each word versus building a frequency signature key.',
    constraints: [
      '1 <= strs.length <= 10^4',
      '0 <= strs[i].length <= 100',
      'Strings contain only lowercase English letters; target O(N * K) time',
    ],
    optimalComplexity: 'O(N * K) time, O(N * K) space (26-char frequency key)',
    expectedEdgeCases: [
      'Empty strings in the input array',
      'Single-character strings or array of size 1',
      'Delimiter collision if concatenating counts without separators (e.g. 1,10 vs 11,0)',
      'Strings with repeated letters',
    ],
    socraticHints: [
      'Two strings are anagrams if and only if they share what canonical representation?',
      'Sorting each string of length K takes O(K log K). Can you build a canonical key in O(K) since the alphabet has only 26 letters?',
      'Count the 26 letter frequencies per string and serialize with a delimiter like # into a HashMap key grouping the original strings.',
    ],
  },
  {
    slug: 'product-of-array-except-self',
    estimatedMinutes: 9,
    tags: ['Arrays', 'Prefix Sum'],
    prompt:
      'Given an integer array nums, return an array where each index holds the product of every element in nums except nums at that index. You must run in O(N) time without using the division operator, and aim for O(1) extra space beyond the output array.',
    constraints: [
      '2 <= nums.length <= 10^5',
      '-30 <= nums[i] <= 30',
      'Product of any prefix or suffix fits in a 32-bit integer; no division allowed',
    ],
    optimalComplexity: 'O(N) time, O(1) extra space (excluding output array)',
    expectedEdgeCases: [
      'Array containing a single zero (only that index gets a non-zero product)',
      'Array containing two or more zeros (entire output is zeros)',
      'Negative numbers flipping signs',
      'Array of minimum length 2',
    ],
    socraticHints: [
      'For any index i, the product of all other elements splits neatly into what two parts?',
      'If you store prefix products directly in the output array on a left-to-right pass, what single variable do you need on the right-to-left pass?',
      'First fill answer[i] with the product of elements strictly left of i, then walk right-to-left maintaining a running suffix product and multiplying it into answer[i].',
    ],
  },
  {
    slug: 'longest-consecutive-sequence',
    estimatedMinutes: 10,
    tags: ['Arrays', 'HashSet'],
    prompt:
      'Given an unsorted array of integers, return the length of the longest sequence of consecutive integers. Your solution must run in O(N) time, so sorting is not allowed. Explain how you guarantee each number is visited at most twice.',
    constraints: [
      '0 <= nums.length <= 10^5',
      '-10^9 <= nums[i] <= 10^9',
      'Target O(N) time and O(N) space',
    ],
    optimalComplexity: 'O(N) time, O(N) space (HashSet Sequence Starts)',
    expectedEdgeCases: [
      'Empty array returning 0',
      'Duplicate numbers in the input array',
      'Negative integers bridging across zero',
      'All elements non-consecutive (answer is 1)',
    ],
    socraticHints: [
      'Put every number in a HashSet for O(1) lookups. If you expand upward from every number, why could that degrade to O(N squared)?',
      'How can you tell in O(1) time that a number x is the true start of a consecutive sequence?',
      'Only start counting upward from x when x - 1 is NOT in the HashSet. Iterate over the deduplicated set so every element participates in at most one forward scan.',
    ],
  },
  {
    slug: 'top-k-frequent-elements',
    estimatedMinutes: 9,
    tags: ['Arrays', 'HashMap', 'Bucket Sort', 'Heap'],
    prompt:
      'Given an integer array nums and an integer k, return the k most frequent elements in any order. Compare a size-k min-heap against bucket sort to hit strict O(N) time.',
    constraints: [
      '1 <= nums.length <= 10^5',
      '1 <= k <= number of unique elements',
      'Target O(N) time (Bucket Sort) or O(N log k) time (Min-Heap)',
    ],
    optimalComplexity: 'O(N) time, O(N) space (Frequency Bucket Sort)',
    expectedEdgeCases: [
      'k equals the number of unique elements',
      'All elements identical (frequency equals N)',
      'Negative numbers in nums',
      'Single element array with k = 1',
    ],
    socraticHints: [
      'After counting frequencies in a HashMap, what is the maximum possible frequency any element can have?',
      'Since frequencies lie between 1 and N, how can you group elements by frequency without sorting or using a heap?',
      'Create an array of N + 1 buckets indexed by frequency, place each unique number into buckets[freq], and walk from index N down to 1 collecting k items.',
    ],
  },
  {
    slug: 'first-missing-positive',
    estimatedMinutes: 12,
    tags: ['Arrays', 'Cyclic Sort', 'In-Place'],
    prompt:
      'Given an unsorted integer array that may contain negatives, zeros, and duplicates, find the smallest missing positive integer starting from 1. You must achieve O(N) time and O(1) auxiliary space by mutating the array in place.',
    constraints: [
      '1 <= nums.length <= 10^5',
      '-2^31 <= nums[i] <= 2^31 - 1',
      'Strict O(N) time and O(1) extra space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Cyclic Sort / Index Marking)',
    expectedEdgeCases: [
      'Array contains 1 through N consecutively (answer is N + 1)',
      'All elements are negative or zero (answer is 1)',
      'Duplicate values causing infinite swap loops if not checked',
      'Values larger than N or equal to INT_MIN',
    ],
    socraticHints: [
      'For an array of length N, why must the smallest missing positive integer lie strictly in the range 1 to N + 1?',
      'If every valid value v in [1, N] belongs at index v - 1, how can you place values into their home slots in O(N) total swaps?',
      'While nums[i] is in [1, N] and nums[nums[i] - 1] != nums[i], swap them; then scan left-to-right for the first index i where nums[i] != i + 1.',
    ],
  },
  {
    slug: 'next-permutation',
    estimatedMinutes: 10,
    tags: ['Arrays', 'Two Pointers'],
    prompt:
      'Given an array of integers representing a permutation, rearrange it in place into the next lexicographically greater permutation. If the array is already in descending order, rearrange it into the smallest ascending order. Aim for O(N) time and O(1) space.',
    constraints: [
      '1 <= nums.length <= 1000',
      '0 <= nums[i] <= 100',
      'Must modify the array in place with O(1) extra memory',
    ],
    optimalComplexity: 'O(N) time, O(1) space',
    expectedEdgeCases: [
      'Entire array is strictly descending (wrap around to full reverse)',
      'Duplicate values requiring strict inequality when finding the pivot and successor',
      'Single-element array',
      'Already minimal ascending permutation',
    ],
    socraticHints: [
      'Reading from right to left, which part of the array can no longer be made larger by rearranging only its suffix?',
      'Once you find the first dip where nums[i] < nums[i + 1], which element in the descending suffix should you swap with nums[i]?',
      'Swap nums[i] with the rightmost element strictly greater than nums[i], then reverse the suffix from i + 1 to the end so it becomes ascending.',
    ],
  },
  {
    slug: 'majority-element',
    estimatedMinutes: 7,
    tags: ['Arrays', 'Boyer-Moore Voting'],
    prompt:
      'Given an integer array where one majority element is guaranteed to appear strictly more than N divided by 2 times, find and return that element in O(N) time and O(1) extra space.',
    constraints: [
      '1 <= nums.length <= 10^5',
      '-10^9 <= nums[i] <= 10^9',
      'Target O(N) time and O(1) extra space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Boyer-Moore Majority Vote)',
    expectedEdgeCases: [
      'Single-element array',
      'Majority element concentrated at the very end',
      'Negative numbers and zero',
      'What changes if a majority element is not guaranteed (requires a second verification pass)',
    ],
    socraticHints: [
      'If you pair off and cancel out every two distinct elements in the array, which element must survive?',
      'Track a candidate and a running balance counter. What happens when the counter hits zero?',
      'When count is 0, set candidate = num; then increment count if num == candidate else decrement count. The final candidate is the majority element.',
    ],
  },

  // ======================== 2. TWO POINTERS (5) ========================
  {
    slug: 'valid-palindrome',
    estimatedMinutes: 7,
    tags: ['Strings', 'Two Pointers'],
    prompt:
      'Given a string containing letters, digits, spaces, and punctuation, determine whether it reads the same forward and backward after converting uppercase letters to lowercase and ignoring all non-alphanumeric characters. Solve it in O(N) time and O(1) extra space without building a cleaned copy.',
    constraints: [
      '1 <= s.length <= 2 * 10^5',
      's consists of printable ASCII characters',
      'Target O(N) time and O(1) extra space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Two Pointers)',
    expectedEdgeCases: [
      'String containing only spaces and punctuation (valid palindrome)',
      'Single alphanumeric character',
      'Digits mixed with letters (digits count as alphanumeric)',
      'Mixed uppercase and lowercase letters',
    ],
    socraticHints: [
      'Why does filtering into a new string take O(N) extra memory, and how can two pointers avoid it?',
      'When advancing left and right pointers to skip punctuation, what boundary condition prevents them from crossing out of bounds?',
      'Keep left < right inside inner skip loops for non-alphanumeric characters, then compare lowercase characters and return false on the first mismatch.',
    ],
  },
  {
    slug: 'two-sum-ii-input-array-is-sorted',
    estimatedMinutes: 7,
    tags: ['Arrays', 'Two Pointers'],
    prompt:
      'Given a 1-indexed array of integers sorted in non-decreasing order and a target sum, find the two indices whose values sum to target using strict O(1) extra space.',
    constraints: [
      '2 <= numbers.length <= 10^5',
      'Array is sorted in non-decreasing order',
      'Exactly one solution exists; O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Converging Two Pointers)',
    expectedEdgeCases: [
      '1-based index requirement in the returned pair',
      'Duplicate values summing to target',
      'Negative numbers in the sorted array',
      'Potential integer overflow if values are near 32-bit bounds',
    ],
    socraticHints: [
      'Start with pointers at both ends. If numbers[left] + numbers[right] is strictly greater than target, why can you safely discard right?',
      'Similarly, when the sum is too small, which pointer must move to increase the sum?',
      'Move left++ when sum < target and right-- when sum > target; return [left + 1, right + 1] once they match.',
    ],
  },
  {
    slug: '3sum',
    estimatedMinutes: 11,
    tags: ['Arrays', 'Two Pointers', 'Sorting'],
    prompt:
      'Given an integer array nums, return all unique triplets of values that sum to zero. Your solution must not contain duplicate triplets. Walk me through how you achieve O(N squared) time and handle duplicates cleanly.',
    constraints: [
      '3 <= nums.length <= 3000',
      '-10^5 <= nums[i] <= 10^5',
      'Target O(N^2) time and O(1) extra space (excluding sorting/output)',
    ],
    optimalComplexity: 'O(N^2) time, O(1) aux space (Sort + Two Pointers)',
    expectedEdgeCases: [
      'All zeros (e.g. [0, 0, 0, 0] -> only one [0, 0, 0] triplet)',
      'No valid triplets exist (return empty list)',
      'Many repeated numbers requiring duplicate skipping for i, left, and right',
      'Early exit once the fixed first element nums[i] > 0',
    ],
    socraticHints: [
      'If you sort the array first, fixing one element nums[i] turns the remaining problem into what simpler pattern?',
      'How do you avoid duplicate triplets without putting every triplet into a HashSet?',
      'Skip index i if nums[i] == nums[i - 1], run two pointers on [i + 1, n - 1], and after recording a match skip repeated values on both left and right.',
    ],
  },
  {
    slug: 'container-with-most-water',
    estimatedMinutes: 9,
    tags: ['Arrays', 'Two Pointers', 'Greedy'],
    prompt:
      'Given an array of vertical line heights, pick two lines that together with the x-axis hold the maximum area of water. Explain clearly why moving the taller pointer can never yield a better area.',
    constraints: [
      '2 <= height.length <= 10^5',
      '0 <= height[i] <= 10^4',
      'Target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Two Pointers)',
    expectedEdgeCases: [
      'Only two vertical lines',
      'Zero height lines',
      'Equal heights at both pointers (moving either is valid)',
      'Maximum container formed by two narrow tall bars versus two wide shorter bars',
    ],
    socraticHints: [
      'Area is width times min(height[left], height[right]). Starting at maximum width (0 and n - 1), shrinking width can only improve area if what changes?',
      'If you move the taller side inward, can min(height[left], height[right]) ever increase?',
      'Always move the pointer pointing to the shorter line inward, updating maxArea at each step until left meets right.',
    ],
  },
  {
    slug: 'sort-colors',
    estimatedMinutes: 9,
    tags: ['Arrays', 'Two Pointers', 'Dutch National Flag'],
    prompt:
      'Given an array containing only the integers 0, 1, and 2, sort it in place in a single pass using O(1) extra space so all 0s come first, followed by 1s, then 2s.',
    constraints: [
      '1 <= nums.length <= 10^5',
      'nums[i] is 0, 1, or 2',
      'Single-pass O(N) time and O(1) space without built-in sort',
    ],
    optimalComplexity: 'O(N) single-pass time, O(1) space (Dutch National Flag)',
    expectedEdgeCases: [
      'Array missing one or two of the three colors',
      'Single-element array or already sorted array',
      'Do NOT increment mid after swapping with high because the swapped-in value is unexamined',
      'Boundary condition mid <= high (not mid < high)',
    ],
    socraticHints: [
      'Maintain three regions using pointers low, mid, and high: 0s before low, 1s from low to mid - 1, unknown from mid to high, and 2s after high.',
      'When nums[mid] is 2 and you swap it with nums[high], why must you keep mid at the same index on the next iteration?',
      'If nums[mid] == 0 swap with low and advance both low and mid; if 1 advance mid; if 2 swap with high and decrement high only.',
    ],
  },

  // ======================== 3. SLIDING WINDOW (5) ========================
  {
    slug: 'best-time-to-buy-and-sell-stock',
    estimatedMinutes: 7,
    tags: ['Arrays', 'Sliding Window', 'Greedy'],
    prompt:
      'Given an array of daily stock prices, find the maximum profit achievable from one buy followed by one later sell. Return 0 if no profit is possible. Solve in a single pass with O(1) space.',
    constraints: [
      '1 <= prices.length <= 10^5',
      '0 <= prices[i] <= 10^4',
      'Target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space',
    expectedEdgeCases: [
      'Strictly decreasing prices (profit is 0)',
      'Single day of prices (profit is 0)',
      'Global minimum occurs after the best selling peak',
      'Flat identical prices throughout',
    ],
    socraticHints: [
      'If you decide to sell on day i, what single piece of information from days 0 through i - 1 maximizes your profit?',
      'Can you track that value in one variable as you scan left to right?',
      'Track minPriceSoFar initialized to prices[0]; at each day update maxProfit = max(maxProfit, price - minPriceSoFar) and minPriceSoFar = min(minPriceSoFar, price).',
    ],
  },
  {
    slug: 'longest-substring-without-repeating-characters',
    estimatedMinutes: 9,
    tags: ['Strings', 'Sliding Window', 'HashMap'],
    prompt:
      'Given a string s, find the length of the longest contiguous substring that contains no duplicate characters. Walk me through how you shrink the window cleanly in O(N) time.',
    constraints: [
      '0 <= s.length <= 10^5',
      's consists of ASCII letters, digits, symbols, and spaces',
      'Target O(N) time and O(min(N, charset)) space',
    ],
    optimalComplexity: 'O(N) time, O(min(N, charset)) space',
    expectedEdgeCases: [
      'Empty string returning 0',
      'All identical characters (e.g. "bbbbb" -> 1)',
      'Stale duplicate index earlier than left pointer when jumping left (must take max(left, lastSeen + 1))',
      'Spaces and punctuation characters in ASCII',
    ],
    socraticHints: [
      'Maintain a sliding window [left, right] where every character inside is unique. What must happen when s[right] is already in the window?',
      'If you store each character last-seen index in a map or 128-entry array, how can left jump directly instead of stepping one by one?',
      'Update left = max(left, lastSeen[c] + 1) so left never moves backward, record lastSeen[c] = right, and update maxLen = max(maxLen, right - left + 1).',
    ],
  },
  {
    slug: 'longest-repeating-character-replacement',
    estimatedMinutes: 11,
    tags: ['Strings', 'Sliding Window'],
    prompt:
      'Given an uppercase English string s and an integer k, you may replace at most k characters with any uppercase letter. Return the length of the longest substring that can be turned into all identical characters. Explain why you never need to recompute maxFreq when shrinking the window.',
    constraints: [
      '1 <= s.length <= 10^5',
      '0 <= k <= s.length',
      'Uppercase English letters only; target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (26-char counts)',
    expectedEdgeCases: [
      'k = 0 (reduces to longest contiguous run of same character)',
      'k >= s.length (entire string is valid)',
      'Single-character string',
      'Window shrinks by 1 without reducing historical maxFreq',
    ],
    socraticHints: [
      'Inside a window of length L, if the most frequent character occurs maxFreq times, how many replacements are needed to make the whole window uniform?',
      'The window is valid whenever windowLen - maxFreq <= k. Why does keeping historical maxFreq instead of recomputing it over 26 chars still guarantee the exact maximum length?',
      'Because a longer valid window can only occur when a new character exceeds the previous maxFreq; slide left by 1 whenever right - left + 1 - maxFreq > k.',
    ],
  },
  {
    slug: 'minimum-window-substring',
    estimatedMinutes: 13,
    tags: ['Strings', 'Sliding Window', 'HashMap'],
    prompt:
      'Given two strings s and t, return the shortest contiguous substring of s that contains every character of t including duplicate multiplicities, or an empty string if none exists. Aim for O(M + N) time.',
    constraints: [
      '1 <= s.length, t.length <= 10^5',
      'Uppercase and lowercase English letters',
      'Target O(M + N) time and O(1) extra space (fixed ASCII table)',
    ],
    optimalComplexity: 'O(M + N) time, O(1) space (128-entry ASCII frequency array)',
    expectedEdgeCases: [
      't is longer than s (immediately return empty string)',
      't contains duplicate characters (e.g. "AA")',
      'Case sensitivity between uppercase and lowercase letters',
      'No valid window exists in s',
    ],
    socraticHints: [
      'Expand right until the window satisfies all required character counts from t. How can you check validity in O(1) instead of scanning all characters every step?',
      'Track a single integer counter called formed (number of unique required characters meeting their target count) against required.',
      'Once formed == required, shrink left while valid to record the minimum window start and length, decrementing formed the moment a required character drops below its target count.',
    ],
  },
  {
    slug: 'permutation-in-string',
    estimatedMinutes: 9,
    tags: ['Strings', 'Sliding Window'],
    prompt:
      'Given two lowercase strings s1 and s2, return true if s2 contains any contiguous substring that is a permutation of s1. Solve in O(N) time and O(1) space.',
    constraints: [
      '1 <= s1.length, s2.length <= 10^5',
      'Lowercase English letters only',
      'Target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Fixed-Size Sliding Window)',
    expectedEdgeCases: [
      's1 is longer than s2 (immediately return false)',
      's1 equals s2 or has length 1',
      'Repeated characters in s1',
      'Match occurs at the very end of s2',
    ],
    socraticHints: [
      'Every permutation of s1 has the exact same length and 26-letter frequency histogram. What size should your sliding window over s2 be?',
      'Maintain a fixed window of size s1.length and update two frequency counts as one character enters and one leaves.',
      'Track a matches count out of 26 letters so each slide updates in O(1) time and returns true as soon as matches == 26.',
    ],
  },

  // ======================== 4. BINARY SEARCH (5) ========================
  {
    slug: 'search-in-rotated-sorted-array',
    estimatedMinutes: 10,
    tags: ['Binary Search', 'Arrays'],
    prompt:
      'Given a strictly increasing integer array that has been rotated at an unknown pivot, find the index of a target value in O(log N) time, or return -1 if absent. Walk me through how you decide which half to discard.',
    constraints: [
      '1 <= nums.length <= 10^5',
      'All values in nums are distinct',
      'Strict O(log N) time and O(1) space',
    ],
    optimalComplexity: 'O(log N) time, O(1) space',
    expectedEdgeCases: [
      'Array rotated 0 times (fully sorted)',
      'Single-element or two-element array (mid equals left)',
      'Target sits exactly at the pivot boundary',
      'Target is not in the array',
    ],
    socraticHints: [
      'When you split a rotated sorted array at mid, what invariant always holds for at least one of the two halves?',
      'Check if nums[left] <= nums[mid] to see if the left half is sorted. Note the <= for when left == mid.',
      'Once you know which half is cleanly sorted, check if target lies within that half bounds; if so search inside it, otherwise discard it and search the other half.',
    ],
  },
  {
    slug: 'find-minimum-in-rotated-sorted-array',
    estimatedMinutes: 9,
    tags: ['Binary Search', 'Arrays'],
    prompt:
      'Given an array of distinct integers originally sorted in ascending order and then rotated between 1 and N times, return the minimum element in O(log N) time.',
    constraints: [
      '1 <= nums.length <= 10^5',
      'All elements are unique',
      'Strict O(log N) time and O(1) space',
    ],
    optimalComplexity: 'O(log N) time, O(1) space',
    expectedEdgeCases: [
      'Array is not rotated at all (nums[left] < nums[right])',
      'Single-element array',
      'Minimum is at the very last index',
      'Two-element rotated array [2, 1]',
    ],
    socraticHints: [
      'Compare nums[mid] against nums[right]. If nums[mid] > nums[right], which half must contain the inflection point?',
      'If nums[mid] <= nums[right], could mid itself be the minimum element?',
      'Use while (left < right): if nums[mid] > nums[right] set left = mid + 1, else set right = mid. Return nums[left].',
    ],
  },
  {
    slug: 'search-a-2d-matrix',
    estimatedMinutes: 8,
    tags: ['Binary Search', 'Matrix'],
    prompt:
      'You have an M by N integer matrix where each row is sorted left to right and the first element of each row is strictly greater than the last element of the previous row. Determine if a target exists in O(log(M * N)) time.',
    constraints: [
      '1 <= M, N <= 10^4',
      '-10^4 <= matrix[i][j], target <= 10^4',
      'Target O(log(M * N)) time and O(1) space',
    ],
    optimalComplexity: 'O(log(M * N)) time, O(1) space',
    expectedEdgeCases: [
      'Single row or single column matrix',
      'Target smaller than matrix[0][0] or larger than matrix[M-1][N-1]',
      'Target located at the first or last element of a row',
      'Avoid using M instead of N when converting flat index to (row, col)',
    ],
    socraticHints: [
      'Because every row starts higher than the previous row ends, what does the matrix look like if flattened row by row?',
      'How do you map a virtual 1D index mid in [0, M*N - 1] back to (row, col) in O(1)?',
      'Binary search low = 0 to high = M * N - 1, indexing matrix[mid / N][mid % N] with zero extra memory.',
    ],
  },
  {
    slug: 'find-peak-element',
    estimatedMinutes: 9,
    tags: ['Binary Search', 'Arrays'],
    prompt:
      'A peak element is strictly greater than its immediate neighbors, assuming elements outside the array bounds are negative infinity. Given an array where no two adjacent elements are equal, find any peak index in O(log N) time.',
    constraints: [
      '1 <= nums.length <= 10^5',
      'nums[i] != nums[i + 1] for all valid i',
      'Strict O(log N) time and O(1) space',
    ],
    optimalComplexity: 'O(log N) time, O(1) space',
    expectedEdgeCases: [
      'Single-element array (index 0 is a peak)',
      'Strictly increasing array (last element is a peak)',
      'Strictly decreasing array (first element is a peak)',
      'Multiple peaks exist (any valid peak index is accepted)',
    ],
    socraticHints: [
      'At index mid, compare nums[mid] with nums[mid + 1]. If nums[mid] < nums[mid + 1], you are walking uphill to the right—why is a peak guaranteed to exist on the right side?',
      'Conversely, if nums[mid] > nums[mid + 1], can mid itself be a peak?',
      'Use while (left < right): if nums[mid] < nums[mid + 1] set left = mid + 1, else set right = mid. Return left.',
    ],
  },
  {
    slug: 'capacity-to-ship-packages-within-d-days',
    estimatedMinutes: 10,
    tags: ['Binary Search', 'Greedy', 'Arrays'],
    prompt:
      'Packages on a conveyor belt have given weights and must be shipped in exact order within D days. Each day you load consecutive packages up to the ship weight capacity. Find the minimum ship capacity needed to ship everything within D days.',
    constraints: [
      '1 <= D <= weights.length <= 5 * 10^4',
      '1 <= weights[i] <= 500',
      'Target O(N log(sum(weights))) time and O(1) space',
    ],
    optimalComplexity: 'O(N log S) time where S = sum(weights), O(1) space',
    expectedEdgeCases: [
      'D equals 1 (capacity must be sum of all weights)',
      'D equals weights.length (capacity must be max(weights))',
      'Setting low smaller than max(weights) breaks feasibility',
      'Counting the final partial day properly in the greedy simulation',
    ],
    socraticHints: [
      'If a ship of capacity C can finish in D days, can any capacity larger than C also finish in D days?',
      'What are the tightest lower and upper bounds for the binary search over capacity C?',
      'Binary search capacity in [max(weights), sum(weights)]; for each mid, greedily pack packages in order counting days needed and shrink right when days <= D.',
    ],
  },

  // ======================== 5. STACK & MONOTONIC STACK (5) ========================
  {
    slug: 'valid-parentheses',
    estimatedMinutes: 7,
    tags: ['Stack', 'Strings'],
    prompt:
      'Given a string containing only round, square, and curly brackets, determine whether every opening bracket is closed by the same type in the correct nested order. Walk through your stack invariants and edge cases.',
    constraints: [
      '1 <= s.length <= 10^5',
      'Characters are limited to (), [], {}',
      'Target O(N) time and O(N) space',
    ],
    optimalComplexity: 'O(N) time, O(N) space',
    expectedEdgeCases: [
      'Odd-length string (can immediately return false)',
      'Closing bracket encountered when stack is empty',
      'Unclosed opening brackets still left on the stack at the end',
      'Interleaved brackets like "([)]"',
    ],
    socraticHints: [
      'Which opening bracket must be matched first when you encounter a closing bracket?',
      'Push expected closing brackets (or opening brackets) onto a stack; what two failure checks happen on a closing bracket?',
      'Return false if the stack is empty or top does not match, and after scanning the whole string verify the stack is completely empty.',
    ],
  },
  {
    slug: 'min-stack',
    estimatedMinutes: 9,
    tags: ['Stack', 'Design'],
    prompt:
      'Design a stack that supports push, pop, top, and retrieving the minimum element in strict O(1) time for every operation. Explain how you handle duplicate minimums cleanly.',
    constraints: [
      '-2^31 <= val <= 2^31 - 1',
      'Up to 3 * 10^4 calls; pop, top, getMin called on non-empty stacks',
      'Strict O(1) time for all four operations',
    ],
    optimalComplexity: 'O(1) time per operation, O(N) space',
    expectedEdgeCases: [
      'Duplicate minimum values pushed consecutively (must NOT lose minimum on first pop)',
      'Minimum element is popped and previous minimum must be restored',
      '32-bit integer overflow if using delta encoding without 64-bit longs',
      'Single element pushed and popped',
    ],
    socraticHints: [
      'If you only keep a single minValue variable, what breaks the moment you pop the current minimum?',
      'Every prefix of the stack has a fixed minimum. How can you store that minimum alongside each entry or in a parallel stack?',
      'Push (val, min(val, currentMin)) pairs onto the stack (or push onto an auxiliary minStack whenever val <= minStack.peek()), guaranteeing O(1) push, pop, top, and getMin.',
    ],
  },
  {
    slug: 'daily-temperatures',
    estimatedMinutes: 9,
    tags: ['Monotonic Stack', 'Arrays'],
    prompt:
      'Given an array of daily temperatures, return an array where each index tells how many days you must wait until a strictly warmer temperature, or 0 if no warmer future day exists. Solve in O(N) time.',
    constraints: [
      '1 <= temperatures.length <= 10^5',
      '30 <= temperatures[i] <= 100',
      'Target O(N) time and O(N) space',
    ],
    optimalComplexity: 'O(N) time, O(N) space (Monotonic Decreasing Stack)',
    expectedEdgeCases: [
      'Strictly decreasing temperatures (entire answer is zeros)',
      'Equal consecutive temperatures (must wait for STRICTLY warmer)',
      'Single day input returning [0]',
      'Remaining indices on stack at the end default to 0',
    ],
    socraticHints: [
      'As you walk left to right, which past days are still waiting for a warmer day?',
      'If today is warmer than the day at the top of your stack, what can you immediately resolve?',
      'Maintain a monotonic decreasing stack of indices: while stack is non-empty and temp[i] > temp[top], pop prev and set answer[prev] = i - prev, then push i.',
    ],
  },
  {
    slug: 'largest-rectangle-in-histogram',
    estimatedMinutes: 13,
    tags: ['Monotonic Stack', 'Arrays'],
    prompt:
      'Given an array of non-negative bar heights in a histogram where each bar has width 1, find the area of the largest rectangle fitting inside the histogram in strict O(N) time.',
    constraints: [
      '1 <= heights.length <= 10^5',
      '0 <= heights[i] <= 10^4',
      'Strict O(N) time and O(N) space',
    ],
    optimalComplexity: 'O(N) time, O(N) space (Monotonic Increasing Stack)',
    expectedEdgeCases: [
      'All bars strictly increasing (must flush stack at end with sentinel height 0)',
      'Bars of height 0 splitting the histogram',
      'All bars equal height',
      'Width calculation when stack becomes empty after popping (width = i)',
    ],
    socraticHints: [
      'Any maximal rectangle has its height equal to some bar h. How far left and right can bar i extend before hitting a strictly shorter bar?',
      'How does a monotonic increasing stack of indices reveal BOTH the next smaller bar on the right and the previous smaller bar on the left the instant a bar is popped?',
      'Iterate i from 0 to N (treating heights[N] = 0 as a flush sentinel). While heights[i] < heights[top], pop mid, compute width = stack.isEmpty() ? i : i - stack.peek() - 1, and update maxArea.',
    ],
  },
  {
    slug: 'car-fleet',
    estimatedMinutes: 10,
    tags: ['Monotonic Stack', 'Sorting', 'Greedy'],
    prompt:
      'N cars travel along a single-lane road toward a target mile marker from given starting positions and constant speeds. A faster car cannot pass a slower car ahead of it and instead joins its fleet at the slower speed. Return how many distinct car fleets arrive at the target.',
    constraints: [
      '1 <= n <= 10^5',
      '0 <= position[i] < target <= 10^6',
      'All starting positions are unique; target O(N log N) time',
    ],
    optimalComplexity: 'O(N log N) time, O(N) space (Sort by Position + Arrival Time)',
    expectedEdgeCases: [
      'Two cars arriving at the exact same time at target count as ONE fleet',
      'Floating-point division (target - pos) / speed (avoid integer truncation)',
      'Single car returns 1 fleet',
      'Fastest car starts closest to target (never catches anyone)',
    ],
    socraticHints: [
      'Which car can never be blocked by any other car, and why should you process cars from closest to target backward?',
      'Compute each car solo arrival time (target - pos) / speed. When does a car behind catch up to the fleet ahead?',
      'Sort cars by position descending and track the slowest leadTime seen so far; only increment fleetCount when a car arrival time is strictly greater than leadTime.',
    ],
  },

  // ======================== 6. LINKED LIST (6) ========================
  {
    slug: 'reverse-linked-list',
    estimatedMinutes: 7,
    tags: ['Linked List', 'Pointers'],
    prompt:
      'Given the head of a singly linked list, reverse the list in place and return the new head. Compare iterative O(1) space versus recursive O(N) stack space.',
    constraints: [
      '0 <= number of nodes <= 10^4',
      '-5000 <= Node.val <= 5000',
      'Target O(N) time and O(1) extra space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Iterative 3-Pointer Reversal)',
    expectedEdgeCases: [
      'Empty list (head is null)',
      'Single-node list',
      'Losing the rest of the list if next is not saved before rewiring',
      'Leaving a cycle on the original head if its next is not set to null',
    ],
    socraticHints: [
      'Before redirecting curr.next to point backward to prev, what pointer must you save first?',
      'What should prev start as so the original head naturally becomes the tail pointing to null?',
      'Loop while curr != null: save next = curr.next, set curr.next = prev, shift prev = curr and curr = next, and return prev.',
    ],
  },
  {
    slug: 'linked-list-cycle',
    estimatedMinutes: 7,
    tags: ['Linked List', 'Two Pointers', 'Fast & Slow'],
    prompt:
      'Given the head of a singly linked list, determine whether the list contains a cycle using strict O(1) memory. Also be ready to explain why fast and slow pointers are guaranteed to meet without skipping over each other.',
    constraints: [
      '0 <= number of nodes <= 10^4',
      'Strict O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Floyd Tortoise and Hare)',
    expectedEdgeCases: [
      'Empty list or single node with no cycle',
      'Single node pointing to itself',
      'Cycle connects back to the head versus middle of the list',
      'Checking both fast != null and fast.next != null before advancing fast by two',
    ],
    socraticHints: [
      'Move slow by 1 step and fast by 2 steps. Once both enter a cycle, how does the gap between them change on every step?',
      'Because the gap shrinks by exactly 1 node per step, can fast ever jump past slow without landing on it?',
      'While fast != null and fast.next != null, advance slow = slow.next and fast = fast.next.next; return true if slow == fast, else false.',
    ],
  },
  {
    slug: 'merge-two-sorted-lists',
    estimatedMinutes: 7,
    tags: ['Linked List', 'Two Pointers'],
    prompt:
      'Given the heads of two sorted singly linked lists, splice their existing nodes together into one sorted linked list in O(M + N) time and O(1) extra space.',
    constraints: [
      '0 <= list lengths <= 500',
      'Both lists are sorted in non-decreasing order',
      'Target O(M + N) time and O(1) space',
    ],
    optimalComplexity: 'O(M + N) time, O(1) space (Dummy Sentinel Head)',
    expectedEdgeCases: [
      'One or both input lists are null',
      'Lists of very different lengths (attach remaining tail directly)',
      'Duplicate values across both lists',
      'Avoiding special-case head initialization using a dummy sentinel node',
    ],
    socraticHints: [
      'How does a dummy sentinel node eliminate special-case branches for choosing the very first head node?',
      'Once either pointer hits null, do you need to loop through the remaining nodes of the other list?',
      'Attach whichever head is smaller to tail.next, advance that list and tail, and after the loop attach the single remaining non-null list in O(1).',
    ],
  },
  {
    slug: 'remove-nth-node-from-end-of-list',
    estimatedMinutes: 9,
    tags: ['Linked List', 'Two Pointers'],
    prompt:
      'Given the head of a singly linked list and an integer n, remove the nth node from the end of the list in a single pass with O(1) extra space and return the head.',
    constraints: [
      '1 <= list length <= 1000',
      '1 <= n <= list length',
      'Single-pass O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) single-pass time, O(1) space',
    expectedEdgeCases: [
      'Removing the very first head node (n equals list length)',
      'Single-node list with n = 1 (returns null)',
      'Removing the tail node (n = 1)',
      'Off-by-one gap so slow lands on the predecessor of the target node',
    ],
    socraticHints: [
      'To delete a node in a singly linked list, you need a pointer to its predecessor. What happens if the target node is the head itself?',
      'Create a dummy node pointing to head. How many steps ahead of slow should fast start so slow stops right before the nth-from-end node?',
      'Advance fast n + 1 steps from dummy, then move fast and slow together until fast is null; unlink slow.next = slow.next.next and return dummy.next.',
    ],
  },
  {
    slug: 'reorder-list',
    estimatedMinutes: 11,
    tags: ['Linked List', 'Two Pointers'],
    prompt:
      'Given a singly linked list L0 -> L1 -> ... -> Ln, reorder it in place into L0 -> Ln -> L1 -> Ln-1 -> L2 -> Ln-2 without modifying node values. Aim for O(N) time and O(1) extra space.',
    constraints: [
      '1 <= list length <= 5 * 10^4',
      'Modify node pointers in place with O(1) extra space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Find Mid + Reverse + Merge)',
    expectedEdgeCases: [
      'Single-node or two-node list (no-op)',
      'Odd versus even length lists',
      'Forgetting to set slow.next = null to split the two halves causes a cycle',
      'Preserving next pointers during alternating merge',
    ],
    socraticHints: [
      'Notice the reordered list interleaves the first half forward with the second half backward. What three classic linked-list building blocks combine to solve this?',
      'Use fast/slow pointers to find the midpoint and explicitly terminate the first half with slow.next = null.',
      'Reverse the second half in place, then weave nodes alternately from the first half and reversed second half until the second half is exhausted.',
    ],
  },
  {
    slug: 'copy-list-with-random-pointer',
    estimatedMinutes: 11,
    tags: ['Linked List', 'HashMap'],
    prompt:
      'Given a linked list where each node has both a next pointer and a random pointer that may point to any node in the list or null, construct a deep copy of the entire list. Discuss both the HashMap approach and the O(1) space interleaving trick.',
    constraints: [
      '0 <= list length <= 10^4',
      'Random pointer may point to null, self, or an earlier/later node',
      'Target O(N) time; O(N) space (HashMap) or O(1) aux space (Interleaving)',
    ],
    optimalComplexity: 'O(N) time, O(1) aux space (Interleaving) or O(N) space (HashMap)',
    expectedEdgeCases: [
      'Empty list returning null',
      'Node random pointer pointing to itself',
      'Multiple nodes sharing the same random target',
      'Restoring the original list pointers intact when using O(1) interleaving',
    ],
    socraticHints: [
      'Why can you not wire random pointers in a single naive pass before all cloned nodes exist?',
      'A HashMap from original node to cloned node solves it in two passes. Can you encode that exact mapping right inside the list itself for O(1) extra space?',
      'Interleave each clone directly after its original node (A -> A\' -> B -> B\'), wire A\'.random = A.random.next, then unzip the two lists cleanly.',
    ],
  },

  // ======================== 7. TREES & BST (8) ========================
  {
    slug: 'invert-binary-tree',
    estimatedMinutes: 7,
    tags: ['Trees', 'DFS', 'BFS'],
    prompt:
      'Given the root of a binary tree, mirror the tree by swapping the left and right child of every node and return the root. Discuss recursion stack depth on skewed trees versus an iterative queue.',
    constraints: [
      '0 <= number of nodes <= 10^4',
      'Target O(N) time and O(H) space where H is tree height',
    ],
    optimalComplexity: 'O(N) time, O(H) space (DFS) or O(W) space (BFS)',
    expectedEdgeCases: [
      'Null root returning null',
      'Single-node tree',
      'Completely skewed tree (height equals N)',
      'Nodes with only one child',
    ],
    socraticHints: [
      'At any node, does swapping left and right children before or after recursing change the final mirrored tree?',
      'What is the space complexity on a balanced tree versus a completely skewed linked-list-like tree?',
      'Base case: return null if root is null; swap root.left and root.right, recurse on both children (or use an explicit queue for BFS), and return root.',
    ],
  },
  {
    slug: 'maximum-depth-of-binary-tree',
    estimatedMinutes: 7,
    tags: ['Trees', 'DFS', 'BFS'],
    prompt:
      'Given the root of a binary tree, return its maximum depth, defined as the number of nodes along the longest path from the root down to the farthest leaf node.',
    constraints: [
      '0 <= number of nodes <= 10^4',
      'Target O(N) time and O(H) space',
    ],
    optimalComplexity: 'O(N) time, O(H) space (DFS)',
    expectedEdgeCases: [
      'Empty tree has depth 0',
      'Single root node has depth 1',
      'Skewed tree of depth N causing deep recursion',
      'Unbalanced branches with very different depths',
    ],
    socraticHints: [
      'If you know the maximum depth of the left subtree and right subtree, how do you compute the depth at the current node?',
      'What base value should a null child return so a single leaf node evaluates to depth 1?',
      'Return 0 for null, otherwise return 1 + max(maxDepth(left), maxDepth(right)); or count levels in an iterative BFS.',
    ],
  },
  {
    slug: 'diameter-of-binary-tree',
    estimatedMinutes: 9,
    tags: ['Trees', 'DFS'],
    prompt:
      'Given the root of a binary tree, return the length of its diameter, defined as the number of edges on the longest path between any two nodes in the tree. Note that the longest path does not have to pass through the root.',
    constraints: [
      '1 <= number of nodes <= 10^4',
      'Target O(N) time and O(H) space (single DFS pass)',
    ],
    optimalComplexity: 'O(N) time, O(H) space',
    expectedEdgeCases: [
      'Single-node tree has diameter 0 edges',
      'Longest path lies entirely inside one subtree without passing through root',
      'Confusing edge count versus node count',
      'Recomputing height at every node accidentally creates O(N^2) time',
    ],
    socraticHints: [
      'For a path whose highest turning point is node u, how does its edge length relate to the heights of u.left and u.right?',
      'What should your recursive DFS return to its parent versus what should it update in a shared maxDiameter variable?',
      'In a single post-order DFS, compute leftH and rightH, update maxDiameter = max(maxDiameter, leftH + rightH), and return 1 + max(leftH, rightH) to the parent.',
    ],
  },
  {
    slug: 'binary-tree-level-order-traversal',
    estimatedMinutes: 8,
    tags: ['Trees', 'BFS', 'Queue'],
    prompt:
      'Given the root of a binary tree, return its node values grouped level by level from top to bottom and left to right. Walk through how you separate levels cleanly in a single queue.',
    constraints: [
      '0 <= number of nodes <= 10^4',
      'Target O(N) time and O(W) space where W is max tree width',
    ],
    optimalComplexity: 'O(N) time, O(W) space (BFS Queue)',
    expectedEdgeCases: [
      'Null root returning empty list',
      'Tree with only left children or only right children',
      'Forgetting to snapshot queue.size() before iterating the current level',
      'Full bottom level containing up to N / 2 nodes',
    ],
    socraticHints: [
      'With a FIFO queue starting with root, how do you know exactly how many nodes belong to the current level before enqueuing children?',
      'Capture levelSize = queue.size() at the start of each outer loop iteration.',
      'Pop exactly levelSize nodes into the current level list, enqueuing each non-null left and right child for the next level.',
    ],
  },
  {
    slug: 'validate-binary-search-tree',
    estimatedMinutes: 10,
    tags: ['Trees', 'BST', 'DFS'],
    prompt:
      'Given the root of a binary tree, determine whether it is a valid Binary Search Tree where every node in a left subtree is strictly less than the node and every node in a right subtree is strictly greater. Explain why checking only immediate children is wrong.',
    constraints: [
      '1 <= number of nodes <= 10^4',
      '-2^31 <= Node.val <= 2^31 - 1',
      'Target O(N) time and O(H) space',
    ],
    optimalComplexity: 'O(N) time, O(H) space (Min/Max Bounds DFS or Inorder Traversal)',
    expectedEdgeCases: [
      'Grandchild violates an ancestor bound even though it satisfies its direct parent',
      'Duplicate node values (BST requires STRICT inequality)',
      'Node value equal to INT_MIN or INT_MAX (use 64-bit bounds or nullable node bounds)',
      'Single-node tree is always valid',
    ],
    socraticHints: [
      'Give a quick counterexample showing why checking left.val < root.val < right.val locally fails.',
      'As you descend left or right from a node, what valid (minBound, maxBound) interval must every descendant satisfy?',
      'Pass (low, high) bounds down recursively (or verify strictly increasing values during inorder traversal), using null/Long bounds to avoid 32-bit INT_MIN/INT_MAX bugs.',
    ],
  },
  {
    slug: 'kth-smallest-element-in-a-bst',
    estimatedMinutes: 9,
    tags: ['Trees', 'BST', 'Inorder Traversal'],
    prompt:
      'Given the root of a Binary Search Tree and an integer k, return the kth smallest value (1-indexed) in the tree. Also discuss how you would optimize frequent queries if the BST is mutated often.',
    constraints: [
      '1 <= k <= N <= 10^4',
      'Target O(H + k) time and O(H) space',
    ],
    optimalComplexity: 'O(H + k) time, O(H) space (Early-Exit Iterative Inorder)',
    expectedEdgeCases: [
      'k = 1 (leftmost node in the tree)',
      'k = N (rightmost node in the tree)',
      'Single-node tree',
      'Follow-up: augment each node with subtree size for O(H) queries under inserts/deletes',
    ],
    socraticHints: [
      'Which traversal visits a Binary Search Tree in exact ascending sorted order?',
      'Why is an iterative stack-based inorder traversal better than collecting all N nodes into an array?',
      'Walk left pushing nodes onto a stack; on each pop decrement k and return immediately when k == 0, visiting only O(H + k) nodes.',
    ],
  },
  {
    slug: 'binary-tree-maximum-path-sum',
    estimatedMinutes: 13,
    tags: ['Trees', 'DFS', 'Dynamic Programming'],
    prompt:
      'Given a binary tree whose nodes can contain negative integers, find the maximum sum along any valid path connecting nodes via parent-child edges without revisiting any node. The path must contain at least one node and does not need to pass through the root.',
    constraints: [
      '1 <= number of nodes <= 3 * 10^4',
      '-1000 <= Node.val <= 1000',
      'Target O(N) time and O(H) space',
    ],
    optimalComplexity: 'O(N) time, O(H) space (Post-Order Tree DP)',
    expectedEdgeCases: [
      'All node values are negative (must initialize global max to -Infinity, NOT 0)',
      'Negative child subtrees should be clamped to 0 (ignored)',
      'A path cannot fork twice—only ONE branch can be returned upward to the parent',
      'Single-node negative tree',
    ],
    socraticHints: [
      'At node u, distinguish between the best arch path that turns at u (left + u + right) versus the best single-branch gain u can pass up to its parent.',
      'If a child subtree returns a negative gain, should you include it in your path?',
      'Compute leftGain = max(0, dfs(left)) and rightGain = max(0, dfs(right)), update globalMax with u.val + leftGain + rightGain, and return u.val + max(leftGain, rightGain).',
    ],
  },
  {
    slug: 'construct-binary-tree-from-preorder-and-inorder-traversal',
    estimatedMinutes: 11,
    tags: ['Trees', 'Divide and Conquer', 'HashMap'],
    prompt:
      'Given two integer arrays representing the preorder and inorder traversals of a binary tree with unique values, reconstruct and return the binary tree in O(N) time.',
    constraints: [
      '1 <= preorder.length == inorder.length <= 10^4',
      'All node values are unique',
      'Target O(N) time and O(N) space',
    ],
    optimalComplexity: 'O(N) time, O(N) space (HashMap Index Lookup + Recursion)',
    expectedEdgeCases: [
      'Single-node tree',
      'Completely left-skewed or right-skewed tree',
      'Linear scan in inorder array causes O(N^2) time on skewed trees without a HashMap',
      'Array slicing inside recursion causes O(N^2) time/space—pass index bounds instead',
    ],
    socraticHints: [
      'In preorder traversal, which element is guaranteed to be the root of the current subtree?',
      'Once you locate that root in the inorder array, what do the elements strictly left and strictly right of it represent?',
      'Pre-index value -> inorder index in a HashMap, advance a shared preorder index pointer, and recurse with (inLeft, mid - 1) and (mid + 1, inRight) bounds in O(N) total time.',
    ],
  },

  // ======================== 8. GRAPHS, TOPO SORT & UNION-FIND (7) ========================
  {
    slug: 'number-of-islands',
    estimatedMinutes: 9,
    tags: ['Graphs', 'BFS', 'DFS', 'Matrix'],
    prompt:
      'Given an M by N grid of 1s representing land and 0s representing water, count the number of distinct islands connected horizontally or vertically. Compare DFS versus BFS and discuss avoiding stack overflow on huge grids.',
    constraints: [
      '1 <= M, N <= 300',
      '4-directional adjacency only (no diagonals)',
      'Target O(M * N) time',
    ],
    optimalComplexity: 'O(M * N) time, O(min(M, N)) BFS space or O(M * N) DFS space',
    expectedEdgeCases: [
      'Grid of all water (0 islands)',
      'Grid of all land (1 island; DFS recursion depth could reach M * N)',
      'Diagonal land cells do NOT connect',
      'Mark cells visited when enqueuing in BFS (not on pop) to prevent duplicate queue entries',
    ],
    socraticHints: [
      'Whenever your scan finds an unvisited land cell, what should you do to ensure the rest of that island is never counted again?',
      'Why is marking a cell visited right as you push it onto a BFS queue critical?',
      'Iterate over every cell; when grid[r][c] == 1, increment island count and run BFS/DFS to sink all 4-directionally connected land cells to 0.',
    ],
  },
  {
    slug: 'clone-graph',
    estimatedMinutes: 9,
    tags: ['Graphs', 'HashMap', 'BFS', 'DFS'],
    prompt:
      'Given a reference to a node in a connected undirected graph, return a deep copy of the entire graph. Explain how you handle cycles without infinite recursion or duplicate nodes.',
    constraints: [
      '0 <= number of nodes <= 1000',
      'Graph may contain cycles; no self-loops or repeated edges',
      'Target O(V + E) time and O(V) space',
    ],
    optimalComplexity: 'O(V + E) time, O(V) space',
    expectedEdgeCases: [
      'Null input node returns null',
      'Single node with zero neighbors',
      'Undirected cycles causing infinite loops if clone is not inserted into map BEFORE recursing',
      'Disconnected components (guaranteed connected here, note assumption)',
    ],
    socraticHints: [
      'What data structure maps every original graph node to its newly allocated clone?',
      'In DFS, if you recurse on neighbors BEFORE storing map[orig] = clone, what happens when a cycle points back to orig?',
      'Insert clone into visitedMap immediately upon creation, then recursively or iteratively clone and append all neighbors in O(V + E) time.',
    ],
  },
  {
    slug: 'pacific-atlantic-water-flow',
    estimatedMinutes: 12,
    tags: ['Graphs', 'BFS', 'DFS', 'Matrix'],
    prompt:
      'Given an M by N island height grid where the top and left borders touch the Pacific Ocean and the bottom and right borders touch the Atlantic Ocean, water flows to adjacent cells of equal or lower height. Return all cells that can reach both oceans in O(M * N) time.',
    constraints: [
      '1 <= M, N <= 200',
      '0 <= heights[r][c] <= 10^5',
      'Target O(M * N) time and O(M * N) space',
    ],
    optimalComplexity: 'O(M * N) time, O(M * N) space (Reverse Multi-Source BFS/DFS)',
    expectedEdgeCases: [
      '1 by 1 grid (cell touches both oceans)',
      'Equal-height flat plateaus (water CAN flow between equal heights)',
      'Top-right and bottom-left corners touch both oceans directly',
      'Running DFS from every cell independently degrades to O((M*N)^2)',
    ],
    socraticHints: [
      'Instead of starting from every inland cell and flowing downhill, what happens if you start from the ocean edges and walk UPHILL?',
      'How many multi-source traversals do you need—one for Pacific borders and one for Atlantic borders?',
      'Seed two visited grids from the Pacific edges and Atlantic edges, traverse to neighbors with height >= current, and collect all cells marked in both grids.',
    ],
  },
  {
    slug: 'course-schedule-ii',
    estimatedMinutes: 10,
    tags: ['Graphs', 'Topological Sort', 'BFS'],
    prompt:
      'Given N courses and directed prerequisite pairs [a, b] meaning b must be taken before a, return a valid ordering to finish all courses, or an empty array if a cycle makes completion impossible.',
    constraints: [
      '1 <= N <= 10^5',
      '0 <= prerequisites.length <= 2 * 10^5',
      'Target O(V + E) time and O(V + E) space',
    ],
    optimalComplexity: 'O(V + E) time, O(V + E) space (Kahn Algorithm)',
    expectedEdgeCases: [
      'Zero prerequisites (any order 0..N-1 is valid)',
      'Cycle in a disconnected component (result length < N -> return empty array)',
      'Multiple valid topological orders exist',
      'Directing edge from prerequisite b -> course a (not reversed)',
    ],
    socraticHints: [
      'Make sure your edge direction goes from prerequisite b to dependent course a. Which courses have zero prerequisites remaining?',
      'Use Kahn algorithm: enqueue all nodes with in-degree 0, append each popped node to the order, and decrement neighbor in-degrees.',
      'After the queue drains, return the ordering only if its length equals N; otherwise a cycle prevented remaining courses from reaching in-degree 0, so return empty.',
    ],
  },
  {
    slug: 'redundant-connection',
    estimatedMinutes: 10,
    tags: ['Graphs', 'Union-Find', 'Disjoint Set'],
    prompt:
      'A tree of N nodes was augmented with one extra undirected edge, creating exactly one cycle. Given the list of edges in order, return the last edge that can be removed so the remaining graph is a tree. Aim for near-O(N) time.',
    constraints: [
      '3 <= N <= 10^4',
      'Edges are 1-indexed from 1 to N',
      'Target O(N * alpha(N)) time using Union-Find',
    ],
    optimalComplexity: 'O(N * alpha(N)) time, O(N) space (Disjoint Set Union)',
    expectedEdgeCases: [
      '1-based node numbering (allocate parent array of size N + 1)',
      'Multiple edges form the cycle—Union-Find naturally catches the LAST edge in input order',
      'Path compression + union by rank keeps find nearly O(1)',
      'Graph has no self-loops or duplicate edges',
    ],
    socraticHints: [
      'If you add edges one by one to an empty graph of N isolated vertices, what tells you an edge just closed a cycle?',
      'What data structure tracks connected components and tests whether two endpoints already belong to the same component in near-O(1)?',
      'Initialize a Union-Find with path compression and rank. For each edge (u, v), if find(u) == find(v), return that edge immediately; otherwise union(u, v).',
    ],
  },
  {
    slug: 'network-delay-time',
    estimatedMinutes: 11,
    tags: ['Graphs', 'Dijkstra', 'Heap', 'Shortest Path'],
    prompt:
      'Given a directed weighted network of N nodes with non-negative travel times and a source node k, find the minimum time for a signal sent from k to reach all N nodes, or return -1 if any node is unreachable.',
    constraints: [
      '1 <= k <= N <= 1000',
      '0 <= weight <= 100',
      'Target O((V + E) log V) time using Dijkstra',
    ],
    optimalComplexity: 'O((V + E) log V) time, O(V + E) space (Min-Heap Dijkstra)',
    expectedEdgeCases: [
      'Unreachable node (visited count < N -> return -1)',
      'Zero-weight edges',
      'Stale duplicate entries in the min-heap (skip if dist > bestDist[u])',
      'Why Dijkstra fails if negative edge weights were allowed',
    ],
    socraticHints: [
      'Because all edge weights are non-negative, which shortest-path algorithm finds the minimum arrival time from source k to every node?',
      'Once you have the shortest arrival time to all N nodes, what single number represents the time until ALL nodes have received the signal?',
      'Run min-heap Dijkstra from k skipping stale popped distances; if all N nodes are reached return max(dist), otherwise return -1.',
    ],
  },
  {
    slug: 'cheapest-flights-within-k-stops',
    estimatedMinutes: 12,
    tags: ['Graphs', 'Bellman-Ford', 'BFS', 'Shortest Path'],
    prompt:
      'Given N cities, directed flights with prices, a source, a destination, and a maximum number of intermediate stops k, find the cheapest price from source to destination with at most k stops, or return -1 if impossible. Explain why standard Dijkstra breaks here.',
    constraints: [
      '1 <= N <= 100',
      '0 <= k < N',
      'Target O(k * E) time using bounded Bellman-Ford',
    ],
    optimalComplexity: 'O(k * E) time, O(N) space (k + 1 rounds of Bellman-Ford)',
    expectedEdgeCases: [
      'k = 0 allows only direct flights (1 edge, so k + 1 relaxation rounds)',
      'Relaxing in place within the same round accidentally allows more than k + 1 edges (must copy prices array each round)',
      'A more expensive path with fewer stops may beat a cheaper path that exceeds k stops',
      'Destination unreachable within k stops returns -1',
    ],
    socraticHints: [
      'A path with at most k intermediate stops has at most how many flight edges?',
      'If you relax all flights for exactly k + 1 rounds (like Bellman-Ford), why must you read from the previous round distance array while writing to a fresh copy?',
      'Initialize dist[src] = 0, run k + 1 iterations relaxing every edge (u, v, w) from prevDist into nextDist, and return dist[dst] or -1 if still infinity.',
    ],
  },

  // ======================== 9. HEAPS / PRIORITY QUEUE (4) ========================
  {
    slug: 'kth-largest-element-in-an-array',
    estimatedMinutes: 10,
    tags: ['Heap', 'Quickselect', 'Arrays'],
    prompt:
      'Given an unsorted integer array and an integer k, return the kth largest element in sorted order (not the kth distinct element) without sorting the entire array. Compare a size-k min-heap versus Quickselect.',
    constraints: [
      '1 <= k <= nums.length <= 10^5',
      '-10^4 <= nums[i] <= 10^4',
      'Target O(N log k) time (Min-Heap) or O(N) average time (Quickselect)',
    ],
    optimalComplexity: 'O(N log k) time, O(k) space (Min-Heap) or O(N) avg time (3-Way Quickselect)',
    expectedEdgeCases: [
      'Duplicate elements (e.g. [3, 2, 3, 1] k=2 -> 3)',
      'k = 1 or k = N',
      'All elements equal (standard Lomuto Quickselect degrades to O(N^2) without 3-way partition or random pivot)',
      'Negative integers in the array',
    ],
    socraticHints: [
      'If you keep a min-heap of size at most k as you stream the array, which element sits at the root of the heap at the end?',
      'How does randomized Quickselect achieve O(N) average time, and what happens if all elements are duplicates?',
      'Maintain a size-k min-heap for deterministic O(N log k), or use randomized 3-way Quickselect targeting index N - k for O(N) expected time.',
    ],
  },
  {
    slug: 'task-scheduler',
    estimatedMinutes: 11,
    tags: ['Heap', 'Greedy', 'HashMap'],
    prompt:
      'Given an array of CPU tasks labeled A through Z and a non-negative cooldown interval n between two identical tasks, find the minimum total CPU intervals needed to finish all tasks (including idle slots). Discuss both the max-heap simulation and the O(N) greedy math formula.',
    constraints: [
      '1 <= tasks.length <= 10^5',
      '0 <= n <= 100',
      'Target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Greedy Idle-Frame Math)',
    expectedEdgeCases: [
      'n = 0 (no cooldown; answer is tasks.length)',
      'Multiple tasks tied for the maximum frequency',
      'Plenty of distinct tasks fill all idle slots (answer must be max(tasks.length, frameFormula))',
      'Only one unique task repeated M times',
    ],
    socraticHints: [
      'Which task frequency creates the primary bottleneck that forces idle slots?',
      'If the most frequent task appears maxFreq times, imagine laying out maxFreq - 1 full frames of width n + 1, plus a final partial frame containing every task tied at maxFreq.',
      'Compute (maxFreq - 1) * (n + 1) + countOfMaxFreqTasks, and return max(tasks.length, that formula) in O(N) time and O(1) space.',
    ],
  },
  {
    slug: 'find-median-from-data-stream',
    estimatedMinutes: 11,
    tags: ['Heap', 'Design', 'Two Heaps'],
    prompt:
      'Design a data structure that supports adding integers from a live stream and querying the median at any time. Achieve O(log N) per insert and O(1) per median lookup.',
    constraints: [
      '-10^5 <= num <= 10^5',
      'Up to 5 * 10^4 calls to addNum and findMedian',
      'Target O(log N) addNum and O(1) findMedian',
    ],
    optimalComplexity: 'O(log N) addNum, O(1) findMedian, O(N) space (Two Heaps)',
    expectedEdgeCases: [
      'Odd versus even total number of elements',
      'Inserting strictly increasing or strictly decreasing numbers',
      'Negative numbers and duplicate values',
      'Follow-up: if numbers are bounded in [0, 100], a 101-bucket frequency array gives O(1) insert and lookup',
    ],
    socraticHints: [
      'To read the median in O(1), you need instant access to the largest element of the lower half and the smallest element of the upper half. Which two heaps give you those two ends?',
      'Keep a max-heap for the lower half and a min-heap for the upper half. What size invariant should you enforce after every insertion?',
      'Push into lower max-heap, move its top to upper min-heap so ordering holds, and rebalance so lower.size() is either equal to upper.size() or larger by 1.',
    ],
  },
  {
    slug: 'k-closest-points-to-origin',
    estimatedMinutes: 9,
    tags: ['Heap', 'Quickselect', 'Geometry'],
    prompt:
      'Given an array of 2D points (x, y) and an integer k, return the k points closest to the origin (0, 0) by Euclidean distance. Avoid unnecessary floating-point square roots and compare a size-k max-heap against Quickselect.',
    constraints: [
      '1 <= k <= points.length <= 10^5',
      '-10^4 <= x, y <= 10^4',
      'Target O(N log k) time (Max-Heap) or O(N) avg time (Quickselect)',
    ],
    optimalComplexity: 'O(N log k) time, O(k) space (Max-Heap) or O(N) avg time (Quickselect)',
    expectedEdgeCases: [
      'Skip Math.sqrt and compare squared distance x*x + y*y directly (exact integer math)',
      'k equals points.length',
      'Tied distances at the kth boundary',
      'Points sitting at the origin (0, 0) or negative coordinates',
    ],
    socraticHints: [
      'Since square root is strictly increasing for non-negative numbers, do you need floating-point arithmetic to compare distances?',
      'To maintain only the k smallest distances while streaming N points, should your size-k heap be a min-heap or a max-heap?',
      'Use a max-heap of size k keyed by x*x + y*y so the farthest point in your top-k set is evicted in O(log k) whenever a closer point arrives.',
    ],
  },

  // ======================== 10. TRIES (3) ========================
  {
    slug: 'implement-trie-prefix-tree',
    estimatedMinutes: 9,
    tags: ['Trie', 'Design', 'Strings'],
    prompt:
      'Design and implement a Trie (prefix tree) supporting insert(word), search(word), and startsWith(prefix) for lowercase English strings. Discuss memory tradeoffs between a 26-slot array versus a HashMap at each node.',
    constraints: [
      '1 <= word.length, prefix.length <= 2000',
      'Lowercase English letters only; up to 3 * 10^4 calls',
      'Target O(L) time per operation where L is string length',
    ],
    optimalComplexity: 'O(L) time per insert/search/startsWith, O(total chars) space',
    expectedEdgeCases: [
      'Searching a prefix of an inserted word that was NOT itself inserted (isEnd flag must be false)',
      'Inserting a shorter word that is a prefix of an already-inserted longer word',
      'Duplicate word insertions',
      'Array of size 26 is faster for lowercase ASCII; HashMap is better for sparse Unicode alphabets',
    ],
    socraticHints: [
      'What two fields does every TrieNode need to distinguish a complete inserted word from a mere prefix?',
      'How do search(word) and startsWith(prefix) share the exact same traversal helper?',
      'Traverse children[c - a] for each character; startsWith returns true if traversal reaches a non-null node, while search additionally checks node.isEnd.',
    ],
  },
  {
    slug: 'design-add-and-search-words-data-structure',
    estimatedMinutes: 10,
    tags: ['Trie', 'DFS', 'Design'],
    prompt:
      'Design a dictionary supporting addWord(word) and search(word), where search patterns may contain dot wildcard characters that match any single lowercase letter.',
    constraints: [
      '1 <= word.length <= 25',
      'At most 2 or 3 wildcards per search query',
      'Target O(L) addWord and DFS-backed Trie search',
    ],
    optimalComplexity: 'O(L) addWord; O(L) search without wildcards, O(26^W * L) with W wildcards',
    expectedEdgeCases: [
      'Query consisting entirely of dots like "..."',
      'Dot at the very last character (must check isEnd on matched children)',
      'Word longer or shorter than any dictionary entry',
      'No words added yet',
    ],
    socraticHints: [
      'A standard Trie handles exact characters in O(L). What should happen during search when the current pattern character is a dot wildcard?',
      'When you see a dot, you must branch across all existing non-null children at that Trie node using recursive DFS.',
      'Return true as soon as any branch reaches index == word.length with node.isEnd == true; otherwise backtrack and return false.',
    ],
  },
  {
    slug: 'word-search-ii',
    estimatedMinutes: 13,
    tags: ['Trie', 'Backtracking', 'Matrix'],
    prompt:
      'Given an M by N board of letters and a list of dictionary words, return all words from the list that can be formed by sequentially adjacent horizontal or vertical cells without reusing a cell within the same word. Explain how combining a Trie with backtracking avoids redundant grid scans.',
    constraints: [
      '1 <= M, N <= 12',
      '1 <= words.length <= 3 * 10^4',
      'Target Trie-guided DFS with pruning',
    ],
    optimalComplexity: 'O(M * N * 4 * 3^(L-1)) worst-case time with aggressive Trie pruning',
    expectedEdgeCases: [
      'Returning the same word multiple times if it appears in two places on the board (null out node.word after finding)',
      'One dictionary word is a prefix of another (do NOT stop DFS after recording the shorter word)',
      'Pruning empty Trie leaves dramatically speeds up repeated searches',
      'Restoring board[r][c] after backtracking',
    ],
    socraticHints: [
      'Running Word Search separately for 30,000 words rescans the board repeatedly. What structure lets you search ALL words simultaneously in one pass per starting cell?',
      'Build a Trie of all target words, storing the full word string at terminal nodes. How do you prevent duplicates and dead-end branches?',
      'On finding node.word, add it to results and clear node.word; keep recursing for longer words, and prune child links from the Trie once a leaf subtree has no remaining words.',
    ],
  },

  // ======================== 11. BACKTRACKING (5) ========================
  {
    slug: 'subsets',
    estimatedMinutes: 8,
    tags: ['Backtracking', 'Bit Manipulation'],
    prompt:
      'Given an integer array of unique elements, return its complete power set (all possible subsets) without duplicates. Walk through the recursion tree and exact time and space complexity.',
    constraints: [
      '1 <= nums.length <= 10',
      'All elements of nums are unique',
      'Target O(N * 2^N) time and O(N) recursion stack space',
    ],
    optimalComplexity: 'O(N * 2^N) time, O(N) auxiliary stack space (O(N * 2^N) output)',
    expectedEdgeCases: [
      'Empty subset [] must be included',
      'Deep-copying the current path list when appending to results (not pushing a mutable reference)',
      'Single-element array produces [[], [x]]',
      'Total number of subsets is always 2^N',
    ],
    socraticHints: [
      'For every element in nums, how many binary choices do you have when building a subset?',
      'At each DFS index, either include nums[i] and recurse on i + 1, or skip nums[i] and recurse on i + 1 (or loop j from start to N - 1).',
      'Remember to snapshot a copy of the current path when adding to the output, and pop the last element on backtrack so you reuse one buffer.',
    ],
  },
  {
    slug: 'combination-sum',
    estimatedMinutes: 10,
    tags: ['Backtracking', 'DFS'],
    prompt:
      'Given an array of distinct positive integers and a target integer, return all unique combinations of candidates that sum to target. You may reuse the same candidate unlimited times, and order within a combination does not matter.',
    constraints: [
      '1 <= candidates.length <= 30',
      '2 <= candidates[i] <= 40; all distinct',
      '1 <= target <= 40',
    ],
    optimalComplexity: 'O(N^(T/M)) time where T = target and M = min(candidates), O(T/M) stack space',
    expectedEdgeCases: [
      'Preventing duplicate permutations like [2, 3] and [3, 2] by enforcing non-decreasing candidate index',
      'Passing i (not i + 1) when reusing the same candidate',
      'Early pruning once remaining < 0 (or sorting candidates and breaking when candidates[i] > remaining)',
      'No combination sums to target (return empty list)',
    ],
    socraticHints: [
      'How do you allow reusing candidates[i] unlimited times while ensuring you never emit both [2, 2, 3] and [3, 2, 2]?',
      'Only consider candidates from startIndex onward; when you pick candidates[i], pass i again as the next startIndex.',
      'Sort candidates first so you can break out of the loop as soon as candidates[i] > remainingTarget, backtracking by popping after each recursive call.',
    ],
  },
  {
    slug: 'permutations',
    estimatedMinutes: 9,
    tags: ['Backtracking', 'DFS'],
    prompt:
      'Given an array of distinct integers, return all possible permutations in any order. Discuss both the used-boolean-array approach and in-place swapping.',
    constraints: [
      '1 <= nums.length <= 6',
      'All integers in nums are unique',
      'Target O(N * N!) time and O(N) recursion stack space',
    ],
    optimalComplexity: 'O(N * N!) time, O(N) aux stack space',
    expectedEdgeCases: [
      'Single-element array returns [[x]]',
      'Deep-copying the buffer when path.size() == nums.length',
      'Restoring the swap or used[i] = false on backtrack',
      'Total permutations is N!',
    ],
    socraticHints: [
      'Unlike subsets or combinations, order matters here—so at every slot you can pick any element not yet used in the current prefix.',
      'How can you pick each remaining element in O(1) without even allocating a used boolean array?',
      'At recursion depth idx, swap nums[idx] with nums[j] for every j from idx to N - 1, recurse on idx + 1, and swap back to restore state.',
    ],
  },
  {
    slug: 'word-search',
    estimatedMinutes: 10,
    tags: ['Backtracking', 'DFS', 'Matrix'],
    prompt:
      'Given an M by N character board and a target word, return true if the word exists as a 4-directionally connected path of cells without reusing any cell twice.',
    constraints: [
      '1 <= M, N <= 6',
      '1 <= word.length <= 15',
      'Target O(M * N * 3^L) time and O(L) stack space',
    ],
    optimalComplexity: 'O(M * N * 3^L) time, O(L) stack space',
    expectedEdgeCases: [
      'Word length exceeds M * N (immediately return false)',
      '1 by 1 board matching single-letter word',
      'Forgetting to restore board[r][c] on backtrack breaks subsequent paths',
      'Pruning by checking board character counts (and reversing word if last char is rarer than first)',
    ],
    socraticHints: [
      'From every cell matching word[0], explore 4 neighbors for word[1], and so on. How do you prevent revisiting a cell in the current path using O(1) extra space?',
      'Temporarily overwrite board[r][c] with a sentinel like # before recursing, and restore the original character immediately afterward.',
      'Notice the branching factor after the first cell is at most 3 (not 4) since you cannot step back to your parent cell.',
    ],
  },
  {
    slug: 'n-queens',
    estimatedMinutes: 12,
    tags: ['Backtracking', 'HashSet'],
    prompt:
      'Place N queens on an N by N chessboard so no two queens attack each other horizontally, vertically, or diagonally. Explain how you test diagonal conflicts in O(1) time during row-by-row backtracking.',
    constraints: [
      '1 <= N <= 9',
      'Return all distinct valid board placements',
      'Target O(N!) time with O(1) conflict checks',
    ],
    optimalComplexity: 'O(N!) time, O(N) auxiliary space (excluding output boards)',
    expectedEdgeCases: [
      'N = 1 has 1 solution; N = 2 and N = 3 have 0 solutions',
      'Negative values of (row - col) if indexing an array instead of a HashSet (offset by N - 1)',
      'Removing col, diag, and antiDiag markers cleanly on backtrack',
      'Placing exactly one queen per row eliminates row-conflict checks automatically',
    ],
    socraticHints: [
      'If you place exactly one queen in each row from 0 to N - 1, what three directions still need conflict checks?',
      'Notice every cell on the same main diagonal shares the exact same (row - col), and every cell on the same anti-diagonal shares (row + col).',
      'Track occupied cols, diag1 (row - col), and diag2 (row + col) in boolean arrays or sets for O(1) placement checks and instant backtracking.',
    ],
  },

  // ======================== 12. 1D & 2D DYNAMIC PROGRAMMING (8) ========================
  {
    slug: 'climbing-stairs',
    estimatedMinutes: 7,
    tags: ['Dynamic Programming', 'Fibonacci'],
    prompt:
      'You are climbing a staircase with N steps and can advance either 1 or 2 steps at a time. Return the total number of distinct ways to reach the top in O(N) time and O(1) space.',
    constraints: [
      '1 <= N <= 45',
      'Target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space',
    expectedEdgeCases: [
      'N = 1 returns 1; N = 2 returns 2',
      'Naive recursion without memoization takes exponential O(2^N) time',
      'Overflow beyond 32-bit int if N > 45',
      'Space optimization from O(N) DP array down to two variables',
    ],
    socraticHints: [
      'To land on step i, what are the only two steps you could have jumped from?',
      'Since ways(i) = ways(i - 1) + ways(i - 2), do you need to store the entire DP array?',
      'Track only prev2 and prev1 in O(1) space, updating curr = prev1 + prev2 for each step up to N.',
    ],
  },
  {
    slug: 'house-robber',
    estimatedMinutes: 8,
    tags: ['Dynamic Programming', 'Arrays'],
    prompt:
      'You are given an array of non-negative cash amounts in houses along a street, where robbing two adjacent houses triggers an alarm. Return the maximum total money you can rob in O(N) time and O(1) extra space.',
    constraints: [
      '1 <= nums.length <= 1000',
      '0 <= nums[i] <= 400',
      'Target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space',
    expectedEdgeCases: [
      'Single house (return nums[0])',
      'Two houses (return max(nums[0], nums[1]))',
      'Skipping TWO adjacent houses in a row can be optimal (e.g. [2, 1, 1, 2] -> 4)',
      'All zeros in the array',
    ],
    socraticHints: [
      'Why does simply comparing even-indexed sum versus odd-indexed sum fail on [2, 1, 1, 2]?',
      'At house i, you choose between robbing it (adding nums[i] to dp[i - 2]) or skipping it (keeping dp[i - 1]).',
      'Maintain just two rolling variables robPrev2 and robPrev1: next = max(robPrev1, robPrev2 + num), achieving O(N) time and O(1) space.',
    ],
  },
  {
    slug: 'word-break',
    estimatedMinutes: 10,
    tags: ['Dynamic Programming', 'Strings', 'HashSet'],
    prompt:
      'Given a string s and a dictionary of words, determine whether s can be segmented into a space-separated sequence of one or more dictionary words, where dictionary words may be reused any number of times.',
    constraints: [
      '1 <= s.length <= 300',
      '1 <= wordDict.length <= 1000; max word length <= 20',
      'Target O(N * L) time where L is max word length',
    ],
    optimalComplexity: 'O(N * L) time (or O(N^2 * L) naive slicing), O(N + dict) space',
    expectedEdgeCases: [
      'Greedy prefix matching fails when a longer or shorter word is needed (e.g. "catsandog" or "aaaaaaa" with ["aaa", "aaaa"])',
      'Empty prefix dp[0] = true base case',
      'Capping the inner loop at maxWordLen bounds work per index to O(L)',
      'Dictionary word longer than s',
    ],
    socraticHints: [
      'Define dp[i] as whether the prefix s[0..i-1] can be validly segmented. What is dp[0]?',
      'To decide dp[i], what earlier split points j < i do you need to check?',
      'Put wordDict into a HashSet; dp[i] is true if any j in [max(0, i - maxWordLen), i - 1] has dp[j] == true and s[j..i) in the set.',
    ],
  },
  {
    slug: 'longest-increasing-subsequence',
    estimatedMinutes: 11,
    tags: ['Dynamic Programming', 'Binary Search', 'Arrays'],
    prompt:
      'Given an integer array nums, return the length of the longest strictly increasing subsequence. First outline the O(N squared) DP, then optimize to O(N log N) using patience sorting with binary search.',
    constraints: [
      '1 <= nums.length <= 10^5',
      '-10^4 <= nums[i] <= 10^4',
      'Target O(N log N) time and O(N) space',
    ],
    optimalComplexity: 'O(N log N) time, O(N) space (Patience Sorting + Binary Search)',
    expectedEdgeCases: [
      'Strictly increasing means equal elements do NOT extend the subsequence (use lower_bound, not upper_bound)',
      'All elements strictly decreasing (answer is 1)',
      'Single-element array (answer is 1)',
      'Clarify that the tails array tracks smallest possible tail per length, NOT the actual subsequence itself',
    ],
    socraticHints: [
      'In O(N^2) DP, dp[i] is the longest LIS ending at i. To beat O(N^2), suppose two increasing subsequences have the same length—which one is strictly better to keep?',
      'Maintain an array tails where tails[k] is the smallest possible ending value of any increasing subsequence of length k + 1. Notice tails is always sorted!',
      'For each num, binary search the first element in tails >= num (lower_bound) and replace it (or append if larger than all); the final length of tails is the LIS length.',
    ],
  },
  {
    slug: 'partition-equal-subset-sum',
    estimatedMinutes: 10,
    tags: ['Dynamic Programming', '0/1 Knapsack'],
    prompt:
      'Given an array of positive integers, determine whether it can be partitioned into two subsets with equal total sum. Explain how this reduces to 0/1 Knapsack and how to optimize space to a 1D array.',
    constraints: [
      '1 <= nums.length <= 200',
      '1 <= nums[i] <= 100',
      'Target O(N * target) time and O(target) space',
    ],
    optimalComplexity: 'O(N * S) time where S = sum/2, O(S) space (1D 0/1 Knapsack)',
    expectedEdgeCases: [
      'Total sum is odd (immediately return false)',
      'Single element larger than totalSum / 2 (immediately return false)',
      'Iterating the 1D DP array FORWARD instead of BACKWARD reuses the same element multiple times (bug!)',
      'Single-element array returns false',
    ],
    socraticHints: [
      'First check totalSum. If it is odd, can two equal subsets exist? If even, what exact subset sum target are you searching for?',
      'With a 1D boolean array dp[0..target], why MUST the inner sum loop iterate backward from target down to num?',
      'Iterating backward ensures dp[s - num] reflects the previous item row (0/1 choice, not unbounded). Return dp[target] early as soon as it becomes true.',
    ],
  },
  {
    slug: 'unique-paths',
    estimatedMinutes: 8,
    tags: ['Dynamic Programming', 'Math', 'Grid'],
    prompt:
      'A robot starts at the top-left corner of an M by N grid and can only move either down or right at each step. Return the total number of unique paths to reach the bottom-right corner. Discuss 2D DP, 1D rolling DP, and the O(min(M, N)) combinatorics formula.',
    constraints: [
      '1 <= M, N <= 100',
      'Answer fits in a 32-bit signed integer',
      'Target O(M * N) time, O(N) space (or O(min(M, N)) time via combinatorics)',
    ],
    optimalComplexity: 'O(min(M, N)) time, O(1) space (Combinatorics) or O(M * N) time, O(N) space (1D DP)',
    expectedEdgeCases: [
      '1 by N or M by 1 grid (always 1 path)',
      'Overflow when computing factorials naively in combinatorics (compute iteratively multiplying and dividing step by step)',
      'Top row and left column all have exactly 1 path',
      '1 by 1 grid returns 1',
    ],
    socraticHints: [
      'Every path to cell (r, c) arrives from either above (r - 1, c) or left (r, c - 1). How can you collapse the 2D table into a single 1D row?',
      'In 1D DP initialized to all 1s, updating dp[c] += dp[c - 1] row by row computes every cell in O(N) space.',
      'Even faster: every path makes exactly (M - 1) down moves and (N - 1) right moves in any order, which is simply C(M + N - 2, M - 1).',
    ],
  },
  {
    slug: 'longest-common-subsequence',
    estimatedMinutes: 10,
    tags: ['Dynamic Programming', 'Strings'],
    prompt:
      'Given two strings text1 and text2, return the length of their longest common subsequence (characters do not need to be contiguous, only in relative order). Discuss both the 2D recurrence and rolling-row space optimization.',
    constraints: [
      '1 <= text1.length, text2.length <= 1000',
      'Lowercase English letters only',
      'Target O(M * N) time and O(min(M, N)) space',
    ],
    optimalComplexity: 'O(M * N) time, O(min(M, N)) space',
    expectedEdgeCases: [
      'No common characters at all (returns 0)',
      'Identical strings (returns full length)',
      'Single-character strings',
      'Preserving diagonal dp[i-1][j-1] before overwriting when using a 1D rolling array',
    ],
    socraticHints: [
      'Compare text1[i] and text2[j]. What happens to the subproblem when the two characters match versus when they differ?',
      'When they match, add 1 to dp[i - 1][j - 1]; when they differ, take max(dp[i - 1][j], dp[i][j - 1]).',
      'Since each row only reads the previous row and left neighbor, keep two rows (or one row plus a prevDiag variable) along the shorter string for O(min(M, N)) space.',
    ],
  },
  {
    slug: 'edit-distance',
    estimatedMinutes: 12,
    tags: ['Dynamic Programming', 'Strings'],
    prompt:
      'Given two strings word1 and word2, return the minimum number of single-character edits—insert, delete, or replace—required to transform word1 into word2.',
    constraints: [
      '0 <= word1.length, word2.length <= 500',
      'Lowercase English letters only',
      'Target O(M * N) time and O(min(M, N)) space',
    ],
    optimalComplexity: 'O(M * N) time, O(min(M, N)) space (Levenshtein DP)',
    expectedEdgeCases: [
      'One or both strings are empty (cost equals length of the non-empty string)',
      'Identical strings (0 operations)',
      'Base cases dp[i][0] = i and dp[0][j] = j',
      'Mapping insert (i, j-1), delete (i-1, j), and replace (i-1, j-1) correctly',
    ],
    socraticHints: [
      'Define dp[i][j] as the minimum edits to convert prefix word1[0..i) into word2[0..j). What are the base cases when i == 0 or j == 0?',
      'If word1[i - 1] == word2[j - 1], no edit is needed so dp[i][j] = dp[i - 1][j - 1]. Otherwise, what three subproblems correspond to insert, delete, and replace?',
      'Take 1 + min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]), and collapse to O(min(M, N)) space using a rolling row plus prevDiag.',
    ],
  },

  // ======================== 13. GREEDY (4) ========================
  {
    slug: 'maximum-subarray',
    estimatedMinutes: 8,
    tags: ['Greedy', 'Dynamic Programming', 'Kadane', 'Arrays'],
    prompt:
      'Given an integer array that can include negative numbers, find the contiguous non-empty subarray with the largest sum and return that sum in O(N) time and O(1) space.',
    constraints: [
      '1 <= nums.length <= 10^5',
      '-10^4 <= nums[i] <= 10^4',
      'Target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Kadane Algorithm)',
    expectedEdgeCases: [
      'All elements are negative (must return the largest single negative number, NOT 0)',
      'Single-element array',
      'All positive numbers (entire array sum)',
      'Resetting currentSum only when currentSum < 0 (or max(num, currentSum + num))',
    ],
    socraticHints: [
      'As you scan to index i, if the best subarray sum ending at i - 1 is negative, does extending it help or hurt nums[i]?',
      'Set currSum = max(nums[i], currSum + nums[i]) at every index.',
      'Initialize both currSum and bestSum to nums[0] (never 0) so all-negative arrays return the exact maximum single element.',
    ],
  },
  {
    slug: 'jump-game',
    estimatedMinutes: 8,
    tags: ['Greedy', 'Arrays'],
    prompt:
      'Given an array of non-negative integers where each element represents your maximum jump length from that index, determine whether you can reach the last index starting from index 0 in O(N) time and O(1) space.',
    constraints: [
      '1 <= nums.length <= 10^4',
      '0 <= nums[i] <= 10^5',
      'Target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Farthest Reachable Index)',
    expectedEdgeCases: [
      'Single-element array [0] (already at the last index -> true)',
      'Zero at index 0 when length > 1 (stuck immediately -> false)',
      'Zero in the middle that can be jumped over versus cannot be jumped over',
      'Early exit once maxReach >= n - 1',
    ],
    socraticHints: [
      'Rather than DP over every reachable index, notice that the set of reachable indices always forms a contiguous prefix [0, maxReach].',
      'As you iterate i from 0 to n - 1, what single check immediately tells you index i is unreachable?',
      'If i > maxReach return false; otherwise update maxReach = max(maxReach, i + nums[i]) and return true once maxReach >= n - 1.',
    ],
  },
  {
    slug: 'jump-game-ii',
    estimatedMinutes: 10,
    tags: ['Greedy', 'BFS', 'Arrays'],
    prompt:
      'Given an array of jump lengths where reaching the last index is guaranteed, return the minimum number of jumps needed to reach the last index in O(N) time and O(1) space.',
    constraints: [
      '1 <= nums.length <= 10^4',
      '0 <= nums[i] <= 1000; reaching the end is guaranteed',
      'Target O(N) time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Implicit Level-Order Greedy)',
    expectedEdgeCases: [
      'Single-element array requires 0 jumps (stop loop at n - 2, NOT n - 1)',
      'First element already reaches or exceeds the end (1 jump)',
      'Elements with value 0 inside the current reachable level',
      'Off-by-one extra jump if looping through index n - 1',
    ],
    socraticHints: [
      'Think of this as BFS where each jump expands one reachable range [left, right] into the next farthest range.',
      'Track currentEnd (boundary of the current jump) and farthest (best reach from anywhere in the current level).',
      'Iterate i from 0 to n - 2 updating farthest = max(farthest, i + nums[i]); whenever i == currentEnd, increment jumps and set currentEnd = farthest.',
    ],
  },
  {
    slug: 'gas-station',
    estimatedMinutes: 10,
    tags: ['Greedy', 'Arrays'],
    prompt:
      'There are N gas stations along a circular route where station i gives gas[i] fuel and traveling to station i + 1 costs cost[i]. Find the unique starting station index that lets you complete the full circuit clockwise, or return -1 if impossible. Aim for O(N) time and O(1) space.',
    constraints: [
      '1 <= N <= 10^5',
      '0 <= gas[i], cost[i] <= 10^4',
      'Target O(N) single-pass time and O(1) space',
    ],
    optimalComplexity: 'O(N) time, O(1) space (Greedy Start Reset)',
    expectedEdgeCases: [
      'Total gas strictly less than total cost (impossible -> -1)',
      'Single station with gas[0] >= cost[0] (returns 0)',
      'Tank drops to exactly 0 at a station (still valid! Only reset when tank < 0)',
      'Starting station is at the very last index N - 1',
    ],
    socraticHints: [
      'First, what global condition on sum(gas) vs sum(cost) guarantees a valid starting point exists?',
      'Suppose you start at station A and run out of fuel trying to reach station B. Why can NO station between A and B be a valid starting point either?',
      'Maintain totalSurplus and currentTank; whenever currentTank < 0, set start = i + 1 and reset currentTank = 0. Return totalSurplus >= 0 ? start : -1.',
    ],
  },

  // ======================== 14. INTERVALS (4) ========================
  {
    slug: 'merge-intervals',
    estimatedMinutes: 9,
    tags: ['Intervals', 'Sorting'],
    prompt:
      'Given an array of intervals [start, end], merge all overlapping intervals and return an array of non-overlapping intervals covering the exact same ranges.',
    constraints: [
      '1 <= intervals.length <= 10^5',
      '0 <= start <= end <= 10^4',
      'Target O(N log N) time',
    ],
    optimalComplexity: 'O(N log N) time, O(N) output space (Sort by Start)',
    expectedEdgeCases: [
      'Touching intervals like [1, 4] and [4, 5] ARE overlapping and must merge to [1, 5]',
      'One interval completely nested inside another like [1, 10] and [2, 5] (use max of ends!)',
      'Unsorted input order',
      'Single interval input',
    ],
    socraticHints: [
      'If you sort all intervals by their start time ascending, how many previously merged intervals do you need to compare the next interval against?',
      'Only the very last interval in your output list! When do two sorted intervals overlap?',
      'If next.start <= last.end, update last.end = max(last.end, next.end); otherwise append next as a new interval.',
    ],
  },
  {
    slug: 'insert-interval',
    estimatedMinutes: 9,
    tags: ['Intervals', 'Arrays'],
    prompt:
      'Given a list of non-overlapping intervals already sorted by start time and one new interval, insert the new interval into the list, merging any overlaps, in O(N) time without re-sorting.',
    constraints: [
      '0 <= intervals.length <= 10^5',
      'Existing intervals are sorted and non-overlapping',
      'Target O(N) time and O(N) output space',
    ],
    optimalComplexity: 'O(N) time, O(N) output space (3-Phase Linear Scan)',
    expectedEdgeCases: [
      'Empty existing intervals list (return [newInterval])',
      'New interval sits strictly before all intervals or strictly after all intervals',
      'New interval bridges across multiple existing intervals',
      'New interval touches boundary endpoints exactly (counts as overlap)',
    ],
    socraticHints: [
      'Divide the scan into three clean phases: intervals ending strictly before newInterval starts, intervals overlapping newInterval, and intervals starting strictly after.',
      'During the middle overlap phase (interval.start <= newEnd), how do you update newStart and newEnd?',
      'Push all non-overlapping left intervals, expand newStart = min and newEnd = max across all overlapping intervals, push the merged interval, then append the rest.',
    ],
  },
  {
    slug: 'non-overlapping-intervals',
    estimatedMinutes: 9,
    tags: ['Intervals', 'Greedy', 'Sorting'],
    prompt:
      'Given an array of intervals, return the minimum number of intervals you must remove to make the remaining intervals mutually non-overlapping. Touching endpoints like [1, 2] and [2, 3] are considered non-overlapping. Explain why sorting by end time is optimal.',
    constraints: [
      '1 <= intervals.length <= 10^5',
      '-5 * 10^4 <= start < end <= 5 * 10^4',
      'Target O(N log N) time and O(1) extra space',
    ],
    optimalComplexity: 'O(N log N) time, O(1) aux space (Sort by End Time)',
    expectedEdgeCases: [
      'Touching intervals [1, 2] and [2, 3] do NOT overlap (keep both)',
      'Duplicate identical intervals',
      'One very long interval spanning many short non-overlapping intervals (greedy must drop the long one)',
      'Negative coordinates',
    ],
    socraticHints: [
      'Removing the minimum number of intervals is identical to keeping the maximum number of non-overlapping intervals.',
      'When two intervals overlap, which one leaves the most room for future intervals—the one that ends earlier or the one that ends later?',
      'Sort by end time ascending, keep prevEnd = intervals[0][1], and for each subsequent interval increment removals if start < prevEnd else update prevEnd = end.',
    ],
  },
  {
    slug: 'minimum-number-of-arrows-to-burst-balloons',
    estimatedMinutes: 9,
    tags: ['Intervals', 'Greedy', 'Sorting'],
    prompt:
      'Balloons are stretched horizontally along the x-axis as intervals [xStart, xEnd]. An arrow shot vertically at coordinate x bursts every balloon where xStart <= x <= xEnd. Find the minimum number of arrows required to burst all balloons.',
    constraints: [
      '1 <= points.length <= 10^5',
      '-2^31 <= xStart < xEnd <= 2^31 - 1',
      'Target O(N log N) time and O(1) extra space',
    ],
    optimalComplexity: 'O(N log N) time, O(1) aux space (Sort by End Coordinate)',
    expectedEdgeCases: [
      '32-bit integer overflow in comparator if writing (a[1] - b[1]) instead of Integer.compare / < >',
      'Touching endpoints [1, 2] and [2, 3] CAN be burst by a single arrow at x = 2',
      'Single balloon returns 1 arrow',
      'Completely disjoint balloons',
    ],
    socraticHints: [
      'To burst the balloon that ends earliest along with as many overlapping balloons as possible, at what exact x coordinate should you fire your arrow?',
      'Fire at the smallest xEnd! Any subsequent balloon with xStart <= arrowX is automatically burst too.',
      'Sort by xEnd ascending (using safe comparison without subtraction overflow), place arrowX = points[0][1], and fire a new arrow only when points[i][0] > arrowX.',
    ],
  },

  // ======================== 15. DATA STRUCTURE DESIGN (3) ========================
  {
    slug: 'insert-delete-getrandom-o1',
    estimatedMinutes: 10,
    tags: ['Design', 'HashMap', 'Arrays'],
    prompt:
      'Design a set data structure supporting insert(val), remove(val), and getRandom()—returning every existing element with uniform probability—all in average O(1) time.',
    constraints: [
      '-2^31 <= val <= 2^31 - 1',
      'Up to 2 * 10^5 calls across all three methods',
      'Strict O(1) average time for insert, remove, and getRandom',
    ],
    optimalComplexity: 'O(1) average time per operation, O(N) space (Array + Index HashMap)',
    expectedEdgeCases: [
      'Removing the very last element in the array (avoid re-inserting it into the map after swapping with itself)',
      'Inserting a duplicate value returns false without mutating the array',
      'Removing a non-existent value returns false',
      'Updating the moved last element index in the HashMap BEFORE deleting the target key',
    ],
    socraticHints: [
      'A HashSet gives O(1) insert and remove, but why can it not support uniform O(1) getRandom()? Conversely, an ArrayList supports O(1) random indexing, so why is removing from the middle slow?',
      'How can you delete an arbitrary index i from an ArrayList in O(1) time if element order does not matter?',
      'Swap the target element with the last array element, update the swapped element index in the HashMap, pop the last slot, and delete the target key from the HashMap.',
    ],
  },
  {
    slug: 'time-based-key-value-store',
    estimatedMinutes: 10,
    tags: ['Design', 'HashMap', 'Binary Search'],
    prompt:
      'Design a time-based key-value store supporting set(key, value, timestamp) and get(key, timestamp), where get returns the value set for key at the largest timestamp less than or equal to the queried timestamp, or empty string if none exists. Timestamps passed to set are strictly increasing.',
    constraints: [
      '1 <= timestamp <= 10^7; timestamps for set are strictly increasing',
      'Up to 2 * 10^5 calls to set and get',
      'Target O(1) set and O(log M) get where M is versions for that key',
    ],
    optimalComplexity: 'O(1) set, O(log M) get, O(total sets) space',
    expectedEdgeCases: [
      'Key has never been set (return empty string)',
      'Query timestamp is strictly smaller than the earliest stored timestamp for that key',
      'Query timestamp is larger than all stored timestamps (return the latest value)',
      'Exact timestamp match',
    ],
    socraticHints: [
      'Because timestamps arrive in strictly increasing order for set, what property does a per-key list of (timestamp, value) pairs automatically have?',
      'Since the per-key list is already sorted by timestamp, set is just O(1) append—how do you answer get(key, timestamp)?',
      'Run binary search (upper_bound minus 1) on the key list to find the rightmost entry with storedTimestamp <= queryTimestamp in O(log M) time.',
    ],
  },
  {
    slug: 'lfu-cache',
    estimatedMinutes: 14,
    tags: ['Design', 'HashMap', 'Doubly Linked List'],
    prompt:
      'Design a Least Frequently Used cache with fixed capacity supporting get(key) and put(key, value) in strict O(1) time. When full, evict the least frequently used key, breaking ties by evicting the least recently used among them.',
    constraints: [
      '0 <= capacity <= 10^4',
      'Up to 2 * 10^5 calls to get and put',
      'Strict O(1) average time per get and put',
    ],
    optimalComplexity: 'O(1) time per get/put, O(capacity) space (Key Map + Freq-to-DLL Map)',
    expectedEdgeCases: [
      'Capacity equal to 0 (put must no-op immediately, get always returns -1)',
      'Updating an existing key increments its frequency without triggering eviction',
      'Updating minFreq when the node leaving the minFreq doubly linked list leaves that bucket empty',
      'New inserted key always resets minFreq to 1',
    ],
    socraticHints: [
      'Unlike LRU, a single doubly linked list is not enough because access frequency jumps by 1. What if you maintain one doubly linked list PER frequency count?',
      'Use two HashMaps—keyToNode and freqToDLL—plus a single integer minFreq tracking the lowest non-empty frequency bucket.',
      'On access, unlink node from freqToDLL[f], increment minFreq if f == minFreq and that list became empty, and push node to the front of freqToDLL[f + 1]; on eviction, pop the tail of freqToDLL[minFreq].',
    ],
  },
];

const ACTIVE_CURATED_SLUGS = new Set([
  'two-sum',
  'product-of-array-except-self',
  'longest-consecutive-sequence',
  '3sum',
  'container-with-most-water',
  'longest-substring-without-repeating-characters',
  'minimum-window-substring',
  'search-in-rotated-sorted-array',
  'daily-temperatures',
  'largest-rectangle-in-histogram',
  'linked-list-cycle',
  'validate-binary-search-tree',
  'binary-tree-maximum-path-sum',
  'number-of-islands',
  'find-median-from-data-stream',
  'implement-trie-prefix-tree',
  'longest-increasing-subsequence',
  'merge-intervals',
]);

// Balanced featured ordering at the top so evaluators immediately see
// DSA + System Design + DevOps + CS Fundamentals.
const FEATURED_ORDER = [
  'dsa-longest-palindromic-substring',
  'sd-upi-payment-ledger',
  'sd-irctc-tatkal-queue',
  'dsa-lru-cache',
  'devops-postgres-99-cpu',
  'cs-dbms-acid-isolation',
  'sd-swiggy-zomato-rider-tracking',
  'devops-redis-cache-stampede',
  'cs-os-deadlocks',
];

const BASE_DSA_SLUG_OVERRIDES = {
  'dsa-median-two-sorted-arrays': 'median-of-two-sorted-arrays',
  'dsa-coin-change-min-coins': 'coin-change',
  'dsa-lca-binary-tree': 'lowest-common-ancestor-of-a-binary-tree',
  'dsa-serialize-deserialize-binary-tree': 'serialize-and-deserialize-binary-tree',
};

function slugToId(slug) {
  return `dsa-${slug}`;
}

function validateProblem(p, seenIds) {
  const requiredStringFields = ['id', 'title', 'category', 'difficulty', 'prompt', 'optimalComplexity'];
  for (const field of requiredStringFields) {
    if (typeof p[field] !== 'string' || p[field].trim().length === 0) {
      throw new Error(`Problem "${p.id || p.title}" missing non-empty string field "${field}"`);
    }
  }
  const requiredArrayFields = ['tags', 'constraints', 'expectedEdgeCases', 'socraticHints'];
  for (const field of requiredArrayFields) {
    if (!Array.isArray(p[field]) || p[field].length === 0) {
      throw new Error(`Problem "${p.id}" missing non-empty array field "${field}"`);
    }
    for (const item of p[field]) {
      if (typeof item !== 'string' || item.trim().length === 0) {
        throw new Error(`Problem "${p.id}" has empty item inside "${field}"`);
      }
    }
  }
  if (typeof p.estimatedMinutes !== 'number' || p.estimatedMinutes <= 0) {
    throw new Error(`Problem "${p.id}" has invalid estimatedMinutes: ${p.estimatedMinutes}`);
  }
  if (!['DSA', 'System Design', 'DevOps', 'CS Fundamentals'].includes(p.category)) {
    throw new Error(`Problem "${p.id}" has invalid category: ${p.category}`);
  }
  if (!['Easy', 'Medium', 'Hard'].includes(p.difficulty)) {
    throw new Error(`Problem "${p.id}" has invalid difficulty: ${p.difficulty}`);
  }
  if (p.category === 'DSA') {
    if (!Number.isInteger(p.leetcodeNumber) || p.leetcodeNumber <= 0) {
      throw new Error(`DSA problem "${p.id}" missing valid integer leetcodeNumber: ${p.leetcodeNumber}`);
    }
  } else if (p.leetcodeNumber !== undefined && p.leetcodeNumber !== null) {
    throw new Error(`Non-DSA problem "${p.id}" must not define leetcodeNumber`);
  }
  if (p.prompt.includes('`') || p.prompt.includes('$')) {
    throw new Error(`Problem "${p.id}" prompt contains disallowed Markdown/LaTeX characters`);
  }
  if (seenIds.has(p.id)) {
    throw new Error(`Duplicate problem ID detected: "${p.id}"`);
  }
  seenIds.add(p.id);
}

async function main() {
  const rawLeetcode = JSON.parse(await fs.readFile(LEETCODE_RAW_PATH, 'utf8'));
  const existingProblems = JSON.parse(await fs.readFile(SHARED_PROBLEMS_PATH, 'utf8'));

  if (!Array.isArray(rawLeetcode) || rawLeetcode.length === 0) {
    throw new Error(`Empty or invalid ${LEETCODE_RAW_PATH}. Run scripts/fetch_leetcode.mjs first.`);
  }

  const allBySlug = new Map();
  const freeBySlug = new Map();
  for (const item of rawLeetcode) {
    if (item.titleSlug) {
      allBySlug.set(item.titleSlug, item);
      if (!item.paidOnly) {
        freeBySlug.set(item.titleSlug, item);
      }
    }
  }

  const allCuratedIds = new Set(CURATED_LEETCODE_SPECS.map((s) => slugToId(s.slug)));

  // Preserve all original non-curated drills (original 32: 14 DSA + 6 SD + 6 DevOps + 6 CS)
  // and enrich base DSA drills with exact LeetCode frontendId numbers.
  const baseProblems = existingProblems
    .filter((p) => !allCuratedIds.has(p.id))
    .map((p) => {
      if (p.category !== 'DSA') {
        const { leetcodeNumber: _omit, ...rest } = p;
        return rest;
      }
      const slug = BASE_DSA_SLUG_OVERRIDES[p.id] || p.id.replace(/^dsa-/, '');
      const lc = allBySlug.get(slug);
      if (!lc) {
        throw new Error(`Base DSA drill "${p.id}" (slug "${slug}") not found in ${LEETCODE_RAW_PATH}`);
      }
      const lcNum = Number.parseInt(lc.frontendId, 10);
      return {
        id: p.id,
        title: p.title,
        leetcodeNumber: lcNum,
        category: p.category,
        difficulty: p.difficulty,
        estimatedMinutes: p.estimatedMinutes,
        tags: p.tags,
        prompt: p.prompt,
        constraints: p.constraints,
        optimalComplexity: p.optimalComplexity,
        expectedEdgeCases: p.expectedEdgeCases,
        socraticHints: p.socraticHints,
      };
    });
  const baseIds = new Set(baseProblems.map((p) => p.id));

  const enrichedCurated = [];
  for (const spec of CURATED_LEETCODE_SPECS) {
    if (!ACTIVE_CURATED_SLUGS.has(spec.slug)) {
      continue;
    }
    const id = slugToId(spec.slug);
    if (baseIds.has(id)) {
      console.log(`Skipping "${id}" (already present in base featured drills).`);
      continue;
    }

    const lc = freeBySlug.get(spec.slug);
    if (!lc) {
      throw new Error(
        `Curated slug "${spec.slug}" was not found as a free (paidOnly: false) problem in ${LEETCODE_RAW_PATH}`
      );
    }

    // Merge curated high-signal pattern tags with up to 4 clean tags
    const mergedTags = Array.from(
      new Set([...spec.tags, ...(lc.topicTags || []).slice(0, 2)])
    ).slice(0, 4);

    enrichedCurated.push({
      id,
      title: lc.title,
      leetcodeNumber: Number.parseInt(lc.frontendId, 10),
      category: 'DSA',
      difficulty: lc.difficulty,
      estimatedMinutes: spec.estimatedMinutes,
      tags: mergedTags,
      prompt: spec.prompt,
      constraints: spec.constraints,
      optimalComplexity: spec.optimalComplexity,
      expectedEdgeCases: spec.expectedEdgeCases,
      socraticHints: spec.socraticHints,
    });
  }

  // Place balanced featured drills first, then remaining base drills, then the 18 curated DSA classics
  const combined = [...baseProblems, ...enrichedCurated];
  const byId = new Map(combined.map((p) => [p.id, p]));
  const finalCatalog = [];
  for (const featuredId of FEATURED_ORDER) {
    const match = byId.get(featuredId);
    if (match) {
      finalCatalog.push(match);
      byId.delete(featuredId);
    }
  }
  for (const p of combined) {
    if (byId.has(p.id)) {
      finalCatalog.push(p);
      byId.delete(p.id);
    }
  }

  // Validate every single problem in the final catalog
  const seenIds = new Set();
  const byCategory = {};
  const byDifficulty = {};
  for (const p of finalCatalog) {
    validateProblem(p, seenIds);
    byCategory[p.category] = (byCategory[p.category] || 0) + 1;
    byDifficulty[p.difficulty] = (byDifficulty[p.difficulty] || 0) + 1;
  }

  const serialized = JSON.stringify(finalCatalog, null, 2) + '\n';
  await fs.writeFile(SHARED_PROBLEMS_PATH, serialized, 'utf8');
  await fs.mkdir(path.dirname(ANDROID_ASSETS_PATH), { recursive: true });
  await fs.writeFile(ANDROID_ASSETS_PATH, serialized, 'utf8');

  console.log(`Validated & wrote ${finalCatalog.length} total drills -> ${SHARED_PROBLEMS_PATH}`);
  console.log(`Synced Android bundled asset -> ${ANDROID_ASSETS_PATH}`);
  console.log('By category:', byCategory);
  console.log('By difficulty:', byDifficulty);
}

main().catch((err) => {
  console.error('curate_vocl_problems failed:', err);
  process.exit(1);
});
